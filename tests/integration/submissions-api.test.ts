import { AwsClient } from "aws4fetch";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import * as submissionsRoute from "@/app/api/v1/submissions/route";
import * as submissionRoute from "@/app/api/v1/submissions/[id]/route";
import * as repositoryRoute from "@/app/api/v1/submissions/[id]/repository/route";
import * as filesRoute from "@/app/api/v1/submissions/[id]/files/route";
import * as fileRoute from "@/app/api/v1/submissions/[id]/files/[fileId]/route";
import * as completeRoute from "@/app/api/v1/submissions/[id]/files/[fileId]/complete/route";
import * as submitRoute from "@/app/api/v1/submissions/[id]/submit/route";
import { openApiDocument } from "@/server/api/openapi";
import type { Actor } from "@/server/authz/policy";
import { db } from "@/server/db";
import { isStorageConfigured } from "@/server/lib/storage";
import { createApiToken, revokeApiToken } from "@/server/modules/api-tokens/service";
import { generateToken } from "@/server/modules/api-tokens/token";
import { setUserSuspended } from "@/server/modules/administration/users";
import { conform } from "../helpers/json-schema";

/**
 * The submission API end to end, through the route handlers: token auth, the
 * four flows, ownership, limits, and that every response matches the OpenAPI
 * document. Creates its own users and tokens; everything is removed afterwards.
 */

// Hostnames are resolved before a repository URL is accepted; the real DNS is not needed here.
vi.mock("node:dns/promises", () => ({
  lookup: async (host: string) => [{ address: host.startsWith("private") ? "10.0.0.7" : "93.184.216.34", family: 4 }],
}));

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
type Handler = (request: NextRequest, ctx: { params: Promise<any> }) => Promise<Response>; // eslint-disable-line @typescript-eslint/no-explicit-any

const TAG = `it-sub-api-${Date.now()}`;
const STARTED = new Date();
const CSV = "district,year\nColombo,2012\nGalle,2012\n";

const handlers = new Map<Handler, string>([
  [submissionsRoute.GET, "get /submissions"],
  [submissionsRoute.POST, "post /submissions"],
  [submissionRoute.GET, "get /submissions/{id}"],
  [submissionRoute.PATCH, "patch /submissions/{id}"],
  [submissionRoute.DELETE, "delete /submissions/{id}"],
  [repositoryRoute.PUT, "put /submissions/{id}/repository"],
  [filesRoute.POST, "post /submissions/{id}/files"],
  [fileRoute.DELETE, "delete /submissions/{id}/files/{fileId}"],
  [completeRoute.POST, "post /submissions/{id}/files/{fileId}/complete"],
  [submitRoute.POST, "post /submissions/{id}/submit"],
]);

const collected: { operation: string; status: number; body: Json | null }[] = [];
let ip = 0;

async function call(
  handler: Handler,
  o: { token?: string | null; method?: string; params?: Json; body?: unknown; headers?: Record<string, string> } = {},
) {
  const method = (handler === submissionsRoute.GET || handler === submissionRoute.GET ? "GET" : o.method) ?? "GET";
  const headers = new Headers({ "x-forwarded-for": `10.77.${Math.floor(++ip / 250)}.${ip % 250}`, ...o.headers });
  if (o.token) headers.set("authorization", `Bearer ${o.token}`);
  if (o.body !== undefined && !headers.has("content-type")) headers.set("content-type", "application/json");
  const request = new NextRequest("http://localhost/api/v1/submissions", {
    method,
    headers,
    body: o.body === undefined ? undefined : typeof o.body === "string" ? o.body : JSON.stringify(o.body),
  });
  const res = await handler(request, { params: Promise.resolve(o.params ?? {}) });
  const text = await res.text();
  const body = text ? (JSON.parse(text) as Json) : null;
  const operation = handlers.get(handler);
  if (operation) collected.push({ operation, status: res.status, body });
  return { status: res.status, headers: res.headers, body };
}

// Each helper names the route it calls; `method` is only needed where a module has several handlers.
const create = (token: string, body: unknown) => call(submissionsRoute.POST, { token, method: "POST", body });
const read = (token: string, id: string) => call(submissionRoute.GET, { token, params: { id } });
const patch = (token: string, id: string, metadata: unknown) =>
  call(submissionRoute.PATCH, { token, method: "PATCH", params: { id }, body: { metadata } });
const remove = (token: string, id: string) => call(submissionRoute.DELETE, { token, method: "DELETE", params: { id } });
const setRepository = (token: string, id: string, url: string) =>
  call(repositoryRoute.PUT, { token, method: "PUT", params: { id }, body: { url } });
const submit = (token: string, id: string) => call(submitRoute.POST, { token, method: "POST", params: { id } });
const requestUpload = (token: string, id: string, name: string, size: number) =>
  call(filesRoute.POST, { token, method: "POST", params: { id }, body: { name, size } });
const complete = (token: string, id: string, fileId: string) => call(completeRoute.POST, { token, method: "POST", params: { id, fileId } });
const removeFile = (token: string, id: string, fileId: string) =>
  call(fileRoute.DELETE, { token, method: "DELETE", params: { id, fileId } });

type Account = { actor: NonNullable<Actor>; token: string; tokenId: string };
const userIds: string[] = [];
const tokenIds: string[] = [];
const submissionIds = new Set<string>();

async function makeUser(key: string, extra: { emailVerified?: boolean; banned?: boolean; banExpires?: Date | null; role?: string } = {}) {
  const user = await db.user.create({
    data: {
      name: `${TAG} ${key}`,
      email: `${TAG}-${key}@example.test`,
      emailVerified: extra.emailVerified ?? true,
      banned: extra.banned ?? false,
      banExpires: extra.banExpires ?? null,
      role: extra.role ?? "contributor",
      profile: { create: { username: `${TAG}-${key}`, displayName: `${TAG} ${key}` } },
    },
  });
  userIds.push(user.id);
  const actor: NonNullable<Actor> = {
    userId: user.id,
    role: (extra.role ?? "contributor") as NonNullable<Actor>["role"],
    emailVerified: extra.emailVerified ?? true,
    banned: false,
  };
  return { id: user.id, actor };
}

/** A token for the user, created straight in the database so any account state can be tested. */
async function rawToken(userId: string, extra: { expiresAt?: Date | null; revokedAt?: Date | null } = {}) {
  const { token, hash, displayPrefix } = generateToken();
  const row = await db.apiToken.create({
    data: {
      userId,
      name: `${TAG} raw`,
      tokenHash: hash,
      displayPrefix,
      expiresAt: extra.expiresAt ?? null,
      revokedAt: extra.revokedAt ?? null,
    },
  });
  tokenIds.push(row.id);
  return { token, tokenId: row.id };
}

async function account(key: string): Promise<Account> {
  const user = await makeUser(key);
  const created = await createApiToken(user.actor, { name: `${TAG} ${key}` });
  if (!created.ok) throw new Error(`could not create a token: ${JSON.stringify(created.errors)}`);
  tokenIds.push(created.id);
  return { actor: user.actor, token: created.token, tokenId: created.id };
}

let alice: Account;
let bob: Account;
let categorySlug: string;
let subcategorySlug: string | null;
let sourceSlug: string;
const tracked = (id: string) => (submissionIds.add(id), id);

function proposal(extra: Json = {}): Json {
  return {
    title: `${TAG} Rainfall by district`,
    summary: "Monthly rainfall totals for each district of Sri Lanka.",
    description: "Monthly rainfall totals, compiled from published bulletins, for every district from 2010 onward.",
    category: categorySlug,
    licenseId: "CC-BY-4.0",
    keywords: ["rainfall", "climate"],
    sources: [{ source: sourceSlug, pageReference: "p. 12" }],
    ...extra,
  };
}

const originalWriteLimit = process.env.API_WRITE_RATE_LIMIT_PER_MINUTE;

beforeAll(async () => {
  // The suite makes far more writes per minute than one real token may; the "limits" suite lowers it again.
  process.env.API_WRITE_RATE_LIMIT_PER_MINUTE = "1000";
  alice = await account("alice");
  bob = await account("bob");
  const category = await db.category.findFirst({ where: { parentId: null, isActive: true }, select: { slug: true, id: true } });
  const source = await db.source.findFirst({ where: { isPublic: true }, select: { slug: true } });
  if (!category || !source) throw new Error("Expected seeded categories and at least one public source (SEED_DEMO=true).");
  categorySlug = category.slug;
  sourceSlug = source.slug;
  subcategorySlug =
    (await db.category.findFirst({ where: { parentId: category.id, isActive: true }, select: { slug: true } }))?.slug ?? null;
});

afterAll(async () => {
  if (originalWriteLimit === undefined) delete process.env.API_WRITE_RATE_LIMIT_PER_MINUTE;
  else process.env.API_WRITE_RATE_LIMIT_PER_MINUTE = originalWriteLimit;
  const subs = await db.submission.findMany({
    where: { OR: [{ id: { in: [...submissionIds] } }, { submitterId: { in: userIds } }] },
    select: { id: true, suggestedSourceId: true, suggestedPublicationId: true },
  });
  const ids = subs.map((s) => s.id);
  await db.job.deleteMany({ where: { OR: ids.map((id) => ({ payload: { path: ["submissionId"], equals: id } })) } });
  await db.job.deleteMany({ where: { type: "repo.inspect", OR: userIds.map((id) => ({ payload: { path: ["userId"], equals: id } })) } });
  await db.auditLog.deleteMany({ where: { OR: [{ actorId: { in: userIds } }, { entityId: { in: [...tokenIds, ...userIds] } }] } });
  await db.submission.deleteMany({ where: { id: { in: ids } } });
  const pubIds = subs.map((s) => s.suggestedPublicationId).filter((x): x is string => Boolean(x));
  const srcIds = subs.map((s) => s.suggestedSourceId).filter((x): x is string => Boolean(x));
  await db.publication.deleteMany({ where: { OR: [{ id: { in: pubIds } }, { sourceId: { in: srcIds } }] } });
  await db.source.deleteMany({ where: { id: { in: srcIds } } });
  await db.apiToken.deleteMany({ where: { OR: [{ id: { in: tokenIds } }, { userId: { in: userIds } }] } });
  await db.user.deleteMany({ where: { id: { in: userIds } } });
  await db.$disconnect();
});

describe("authentication", () => {
  it("answers a missing token with 401 and a challenge, and sends no CORS headers", async () => {
    const res = await call(submissionsRoute.GET);
    expect(res.status).toBe(401);
    expect(res.body?.error.code).toBe("unauthorized");
    expect(res.headers.get("www-authenticate")).toBe('Bearer realm="SLOD API"');
    expect(res.headers.get("access-control-allow-origin")).toBeNull();
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it("refuses malformed, unknown, revoked and expired tokens with one generic 401", async () => {
    const malformed = await call(submissionsRoute.GET, { headers: { authorization: "Basic abc" } });
    expect(malformed.status).toBe(401);
    expect(malformed.headers.get("www-authenticate")).toContain('error="invalid_token"');

    const unknown = await call(submissionsRoute.GET, { token: generateToken().token });
    expect(unknown.status).toBe(401);

    const user = await makeUser("revoked");
    const created = await createApiToken(user.actor, { name: "to revoke" });
    if (!created.ok) throw new Error("setup");
    tokenIds.push(created.id);
    expect((await call(submissionsRoute.GET, { token: created.token })).status).toBe(200);
    expect(await revokeApiToken(user.actor, created.id)).toEqual({ ok: true });
    const revoked = await call(submissionsRoute.GET, { token: created.token });

    const expired = await rawToken(user.id, { expiresAt: new Date(Date.now() - 1000) });
    const lapsed = await call(submissionsRoute.GET, { token: expired.token });

    for (const res of [unknown, revoked, lapsed]) {
      expect(res.status).toBe(401);
      expect(res.body?.error.message).toBe("The token is invalid, expired or revoked.");
    }
  });

  it("refuses suspended accounts with 403, and lets an expired ban through", async () => {
    const banned = await makeUser("banned", { banned: true });
    const token = await rawToken(banned.id);
    const res = await call(submissionsRoute.GET, { token: token.token });
    expect(res.status).toBe(403);
    expect(res.body?.error.code).toBe("forbidden");

    const lapsed = await makeUser("lapsed", { banned: true, banExpires: new Date(Date.now() - 1000) });
    expect((await call(submissionsRoute.GET, { token: (await rawToken(lapsed.id)).token })).status).toBe(200);
  });

  it("lets an unverified account read but not write, with a 403 instead of a misleading 404", async () => {
    const unverified = await makeUser("unverified", { emailVerified: false });
    const { token } = await rawToken(unverified.id);
    expect((await call(submissionsRoute.GET, { token })).status).toBe(200);
    const res = await create(token, { type: "EXTERNAL_REPOSITORY" });
    expect(res.status).toBe(403);
    expect(res.body?.error.code).toBe("forbidden");
  });

  it("records use, but at most once every few minutes", async () => {
    const user = await account("usage");
    expect((await db.apiToken.findUniqueOrThrow({ where: { id: user.tokenId } })).lastUsedAt).toBeNull();
    await call(submissionsRoute.GET, { token: user.token });
    const first = (await db.apiToken.findUniqueOrThrow({ where: { id: user.tokenId } })).lastUsedAt;
    expect(first).not.toBeNull();
    await call(submissionsRoute.GET, { token: user.token });
    expect((await db.apiToken.findUniqueOrThrow({ where: { id: user.tokenId } })).lastUsedAt).toEqual(first);
  });
});

describe("repository submission", () => {
  let id: string;

  it("refuses an empty keyword instead of silently dropping it, and leaves no draft behind", async () => {
    const before = await db.submission.count({ where: { submitterId: alice.actor.userId } });
    const res = await create(alice.token, { type: "EXTERNAL_REPOSITORY", metadata: proposal({ keywords: ["rainfall", ""] }) });
    expect(res.status).toBe(422);
    expect(res.body!.error.details).toEqual([expect.objectContaining({ field: "keywords.1" })]);
    expect(await db.submission.count({ where: { submitterId: alice.actor.userId } })).toBe(before);
  });

  it("creates a draft with metadata, translating slugs and cleaning the input", async () => {
    const res = await create(alice.token, {
      type: "EXTERNAL_REPOSITORY",
      metadata: proposal({ keywords: ["rainfall", " rainfall", "climate"], ...(subcategorySlug ? { subcategory: subcategorySlug } : {}) }),
    });
    expect(res.status).toBe(201);
    id = tracked(res.body!.data.id);
    expect(res.headers.get("location")).toBe(res.body!.data.links.self);
    const data = res.body!.data;
    expect(data).toMatchObject({ type: "EXTERNAL_REPOSITORY", kind: "NEW", status: "DRAFT", repository: null, files: [], dataset: null });
    expect(data.title).toBe(`${TAG} Rainfall by district`);
    expect(data.metadata.category).toBe(categorySlug);
    expect(data.metadata.sources).toEqual([{ source: sourceSlug, pageReference: "p. 12" }]);
    expect(data.metadata.keywords).toEqual(["rainfall", "climate"]);
    expect(JSON.stringify(data)).not.toMatch(/categoryId|sourceId|imageKey|storageKey|submitterId/);
  });

  it("does not leave an empty draft behind when the metadata is invalid", async () => {
    const before = await db.submission.count({ where: { submitterId: alice.actor.userId } });
    const res = await create(alice.token, { type: "EXTERNAL_REPOSITORY", metadata: { title: "x" } });
    expect(res.status).toBe(422);
    expect(res.body!.error.details).toEqual([expect.objectContaining({ field: "title", code: "tooShort" })]);
    expect(await db.submission.count({ where: { submitterId: alice.actor.userId } })).toBe(before);
  });

  it("merges a PATCH into the draft: keys replace, null removes", async () => {
    const res = await patch(alice.token, id, { summary: "Rainfall totals for every district, by month.", useCases: "Planning." });
    expect(res.status).toBe(200);
    expect(res.body!.data.metadata).toMatchObject({
      title: `${TAG} Rainfall by district`,
      summary: "Rainfall totals for every district, by month.",
      useCases: "Planning.",
    });
    const removed = await patch(alice.token, id, { useCases: null });
    expect(removed.body!.data.metadata).not.toHaveProperty("useCases");
    expect(removed.body!.data.metadata.title).toBe(`${TAG} Rainfall by district`);
  });

  it("clears a stale subcategory when the category changes or is removed", async () => {
    if (!subcategorySlug) return; // the seed has no subcategories
    expect((await patch(alice.token, id, { subcategory: subcategorySlug })).body!.data.metadata.subcategory).toBe(subcategorySlug);
    const cleared = await patch(alice.token, id, { category: null });
    expect(cleared.body!.data.metadata).not.toHaveProperty("category");
    expect(cleared.body!.data.metadata).not.toHaveProperty("subcategory");
    expect((await patch(alice.token, id, { category: categorySlug })).body!.data.metadata.category).toBe(categorySlug);
  });

  it("refuses unknown fields, unknown slugs and bad bodies", async () => {
    const unknown = await patch(alice.token, id, { titel: "typo" });
    expect(unknown.status).toBe(422);
    expect(unknown.body!.error.details).toEqual([{ field: "titel", code: "unknownField", message: expect.any(String) }]);

    const slug = await patch(alice.token, id, { category: "no-such-category", sources: [{ source: "no-such-source" }] });
    expect(slug.status).toBe(422);
    expect(slug.body!.error.details.map((d: Json) => d.field).sort()).toEqual(["category", "sources.0.source"]);

    const notJson = await call(submissionRoute.PATCH, {
      token: alice.token,
      method: "PATCH",
      params: { id },
      body: "{nope",
      headers: { "content-type": "application/json" },
    });
    expect(notJson.status).toBe(400);
    const wrongType = await call(submissionRoute.PATCH, {
      token: alice.token,
      method: "PATCH",
      params: { id },
      body: "a=b",
      headers: { "content-type": "text/plain" },
    });
    expect(wrongType.status).toBe(415);
    const unknownKey = await call(submissionsRoute.POST, {
      token: alice.token,
      method: "POST",
      body: { type: "EXTERNAL_REPOSITORY", extra: 1 },
    });
    expect(unknownKey.status).toBe(422);
    const neither = await create(alice.token, {});
    expect(neither.status).toBe(422);
    const both = await create(alice.token, { type: "EXTERNAL_REPOSITORY", dataset: "x" });
    expect(both.status).toBe(422);
  });

  it("checks the repository in the background, and refuses private addresses", async () => {
    const priv = await setRepository(alice.token, id, "https://private.example/repo");
    expect(priv.status).toBe(422);
    expect(priv.body!.error.details[0]).toMatchObject({ field: "url", code: "private_address" });

    const res = await setRepository(alice.token, id, "https://zenodo.org/records/1");
    expect(res.status).toBe(202);
    expect(res.body!.data.repository).toMatchObject({ url: "https://zenodo.org/records/1", inspection: { status: "PENDING" } });
    const jobs = await db.job.findMany({ where: { type: "repo.inspect", payload: { path: ["submissionId"], equals: id } } });
    expect(jobs).toHaveLength(1);
    expect((jobs[0]!.payload as Json).userId).toBe(alice.actor.userId);
  });

  it("sends the draft for review without a Turnstile token, then locks it", async () => {
    const res = await submit(alice.token, id);
    expect(res.status).toBe(200);
    expect(res.body!.data.status).toBe("SUBMITTED");
    expect(res.body!.data.submittedAt).not.toBeNull();

    expect((await patch(alice.token, id, { summary: "Changed after submitting." })).status).toBe(409);
    expect((await remove(alice.token, id)).status).toBe(409);
    expect((await setRepository(alice.token, id, "https://zenodo.org/records/2")).status).toBe(409);
  });

  it("names what is missing when a draft is not ready", async () => {
    const draft = await create(alice.token, { type: "EXTERNAL_REPOSITORY" });
    const draftId = tracked(draft.body!.data.id);
    const res = await submit(alice.token, draftId);
    expect(res.status).toBe(422);
    expect(res.body!.error.details.length).toBeGreaterThan(0);
    expect(res.body!.error.details.every((d: Json) => typeof d.code === "string" && typeof d.message === "string")).toBe(true);
    expect((await remove(alice.token, draftId)).status).toBe(204);
    expect((await read(alice.token, draftId)).status).toBe(404);
  });
});

describe("government source suggestion", () => {
  it("takes a source slug and goes through to review", async () => {
    const res = await create(alice.token, {
      type: "GOVERNMENT_SOURCE",
      metadata: {
        kind: "PUBLICATION",
        existingSource: sourceSlug,
        publicationTitle: `${TAG} Annual report`,
        publicationUrl: "https://example.org/annual-report.pdf",
        publicationType: "ANNUAL_REPORT",
        publicationYear: 2023,
      },
    });
    expect(res.status).toBe(201);
    const id = tracked(res.body!.data.id);
    expect(res.body!.data).toMatchObject({ type: "GOVERNMENT_SOURCE", title: `${TAG} Annual report` });
    expect(res.body!.data.metadata.existingSource).toBe(sourceSlug);
    expect(res.body!.data.metadata).not.toHaveProperty("existingSourceId");

    expect((await patch(alice.token, id, { existingSource: "no-such-source" })).status).toBe(422);
    expect((await submit(alice.token, id)).body!.data.status).toBe("SUBMITTED");
  });
});

describe("update of a published dataset", () => {
  it("starts, re-uses and edits an update, for its contributor only", async () => {
    const dataset = await db.dataset.findFirst({
      where: { publicationStatus: "PUBLISHED" },
      select: { slug: true, title: true, summary: true, updatedAt: true, contributor: { select: { userId: true } } },
    });
    if (!dataset) throw new Error("Expected a published demo dataset");

    // Not the contributor: the dataset is as good as missing.
    const stranger = await create(bob.token, { dataset: dataset.slug });
    expect(stranger.status).toBe(404);
    expect(stranger.body!.error.code).toBe("not_found");

    const owner = await rawToken(dataset.contributor.userId);
    // The owner is a seeded user: only its token (and what we create for it) is ours to remove.
    const first = await create(owner.token, { dataset: dataset.slug });
    expect(first.status).toBe(201);
    const id = tracked(first.body!.data.id);
    expect(first.body!.data).toMatchObject({ kind: "UPDATE", status: "DRAFT", dataset: { slug: dataset.slug, title: dataset.title } });
    expect(first.body!.data.metadata.title).toBe(dataset.title); // pre-filled from the live record

    const again = await create(owner.token, { dataset: dataset.slug });
    expect(again.status).toBe(200);
    expect(again.body!.data.id).toBe(id);

    const edited = await patch(owner.token, id, { summary: `${TAG} A clearer summary of this dataset.` });
    expect(edited.status).toBe(200);
    expect(edited.body!.data.metadata.title).toBe(dataset.title); // untouched fields survive a partial patch

    // The live record is not changed by any of this.
    const live = await db.dataset.findFirstOrThrow({ where: { slug: dataset.slug }, select: { summary: true, updatedAt: true } });
    expect(live).toEqual({ summary: dataset.summary, updatedAt: dataset.updatedAt });
    await db.auditLog.deleteMany({ where: { actorId: dataset.contributor.userId, createdAt: { gte: STARTED } } });
  });
});

describe.skipIf(!isStorageConfigured())("file submission", () => {
  async function putDirect(key: string, body: string) {
    const client = new AwsClient({
      accessKeyId: process.env.S3_ACCESS_KEY_ID!,
      secretAccessKey: process.env.S3_SECRET_ACCESS_KEY!,
      service: "s3",
      region: process.env.S3_REGION || "auto",
    });
    return client.fetch(`${process.env.S3_ENDPOINT!.replace(/\/+$/, "")}/${process.env.S3_BUCKET}/${key}`, { method: "PUT", body });
  }

  it("uploads with a presigned URL, quarantines the file and queues its validation", async () => {
    const created = await create(alice.token, { type: "DIRECT_UPLOAD", metadata: proposal() });
    expect(created.status).toBe(201);
    const id = tracked(created.body!.data.id);

    const ticket = await requestUpload(alice.token, id, "../../Rainfall.CSV", CSV.length);
    expect(ticket.status).toBe(201);
    const { file, upload, links } = ticket.body!.data;
    expect(file).toMatchObject({ name: "Rainfall.CSV", byteSize: CSV.length, status: "PENDING_UPLOAD" });
    expect(upload.method).toBe("PUT");
    expect(new Date(upload.expiresAt).getTime()).toBeGreaterThan(Date.now());
    expect(links.complete).toContain(`/submissions/${id}/files/${file.id}/complete`);

    expect((await fetch(upload.url, { method: "PUT", headers: upload.headers, body: CSV })).status).toBe(200);
    const done = await complete(alice.token, id, file.id);
    expect(done.status).toBe(202);
    expect(done.body!.data).toMatchObject({ id: file.id, status: "QUARANTINED" });
    expect(await db.job.count({ where: { type: "file.validate", payload: { path: ["fileId"], equals: file.id } } })).toBe(1);

    const view = await read(alice.token, id);
    expect(view.body!.data.files).toHaveLength(1);
    expect(JSON.stringify(view.body)).not.toMatch(/quarantine\/|storageKey/);
  });

  it("maps upload problems to API errors", async () => {
    const id = tracked((await create(alice.token, { type: "DIRECT_UPLOAD" })).body!.data.id);
    const bad = await requestUpload(alice.token, id, "tool.exe", 10);
    expect(bad.status).toBe(422);
    expect(bad.body!.error.details[0]).toMatchObject({ field: null, code: "file_type_not_allowed" });

    const noBody = await call(filesRoute.POST, { token: alice.token, method: "POST", params: { id }, body: { name: "a.csv", size: -1 } });
    expect(noBody.status).toBe(422);

    // A size that differs from the declaration is caught at completion.
    const ticket = await requestUpload(alice.token, id, "short.csv", 10);
    const row = await db.submissionFile.findUniqueOrThrow({ where: { id: ticket.body!.data.file.id } });
    await putDirect(row.storageKey, "x".repeat(20));
    const mismatch = await complete(alice.token, id, row.id);
    expect(mismatch.status).toBe(422);
    expect(mismatch.body!.error.details[0].code).toBe("upload_size_mismatch");

    const second = await requestUpload(alice.token, id, "again.csv", CSV.length);
    expect((await removeFile(alice.token, id, second.body!.data.file.id)).status).toBe(204);
    expect((await removeFile(bob.token, id, second.body!.data.file.id)).status).toBe(404);
  });

  it("refuses uploads to a repository submission", async () => {
    const id = tracked((await create(alice.token, { type: "EXTERNAL_REPOSITORY" })).body!.data.id);
    expect((await requestUpload(alice.token, id, "data.csv", 10)).status).toBe(409);
  });
});

describe("ownership", () => {
  it("shows a submission to its owner only, and lists only your own", async () => {
    const id = tracked((await create(alice.token, { type: "EXTERNAL_REPOSITORY", metadata: proposal() })).body!.data.id);
    expect((await read(alice.token, id)).status).toBe(200);
    for (const res of [
      await read(bob.token, id),
      await patch(bob.token, id, { summary: "Hijacked by someone else." }),
      await remove(bob.token, id),
      await submit(bob.token, id),
      await setRepository(bob.token, id, "https://zenodo.org/records/1"),
      await requestUpload(bob.token, id, "data.csv", 10),
    ]) {
      expect(res.status).toBe(404);
      expect(res.body!.error.code).toBe("not_found");
    }
    expect((await read(alice.token, "not-a-uuid")).status).toBe(404);

    const mine = await call(submissionsRoute.GET, { token: bob.token });
    expect(mine.status).toBe(200);
    expect(mine.body!.data.map((s: Json) => s.id)).not.toContain(id);
    const theirs = await call(submissionsRoute.GET, { token: alice.token });
    expect(theirs.body!.data.map((s: Json) => s.id)).toContain(id);
    expect(theirs.body!.meta).toMatchObject({ page: 1 });
  });

  it("answers other methods with a JSON 405 and an Allow header", async () => {
    const res = await call(submissionsRoute.PUT as Handler, { token: alice.token, method: "PUT" });
    expect(res.status).toBe(405);
    expect(res.headers.get("allow")).toBe("GET, POST, OPTIONS");
    expect(res.body!.error.code).toBe("method_not_allowed");
  });
});

describe("limits", () => {
  it("limits writes per token, and leaves other tokens alone", async () => {
    const before = process.env.API_WRITE_RATE_LIMIT_PER_MINUTE;
    process.env.API_WRITE_RATE_LIMIT_PER_MINUTE = "2";
    try {
      const limited = await account("limited");
      const uuid = "00000000-0000-4000-8000-000000000000";
      expect((await remove(limited.token, uuid)).status).toBe(404);
      expect((await remove(limited.token, uuid)).status).toBe(404);
      const third = await remove(limited.token, uuid);
      expect(third.status).toBe(429);
      expect(third.body!.error.code).toBe("rate_limited");
      expect(third.headers.get("ratelimit-limit")).toBe("2");
      expect(Number(third.headers.get("retry-after"))).toBeGreaterThan(0);
      // Reads are not writes: they are not counted against the token.
      expect((await call(submissionsRoute.GET, { token: limited.token })).status).toBe(200);
      const other = await account("other-token");
      expect((await remove(other.token, uuid)).status).toBe(404);
    } finally {
      process.env.API_WRITE_RATE_LIMIT_PER_MINUTE = before;
    }
  });

  it("applies the account's daily limit through the same services as the website", async () => {
    const capped = await account("capped");
    await db.submission.createMany({
      data: Array.from({ length: 20 }, () => ({
        type: "EXTERNAL_REPOSITORY" as const,
        kind: "NEW" as const,
        submitterId: capped.actor.userId,
        proposedMetadata: {},
      })),
    });
    const res = await create(capped.token, { type: "EXTERNAL_REPOSITORY" });
    expect(res.status).toBe(429);
    expect(res.body!.error.code).toBe("rate_limited");
  });
});

describe("token management", () => {
  it("caps active tokens, audits create and revoke, and keeps tokens private", async () => {
    const user = await makeUser("tokens");
    const made: string[] = [];
    for (let i = 0; i < 5; i++) {
      const created = await createApiToken(user.actor, { name: `token ${i}` });
      if (!created.ok) throw new Error("setup");
      tokenIds.push(created.id);
      made.push(created.id);
      expect(created.token.startsWith("slod_pat_")).toBe(true);
    }
    expect(await createApiToken(user.actor, { name: "one too many" })).toEqual({ ok: false, errors: { _form: "tooManyTokens" } });
    expect(await createApiToken(user.actor, { name: "   " })).toMatchObject({ ok: false });
    expect(await createApiToken(user.actor, { name: "x", expiresIn: "7" })).toMatchObject({ ok: false });

    expect(await revokeApiToken(bob.actor, made[0])).toEqual({ ok: false, errors: { _form: "notFound" } });
    expect(await revokeApiToken(user.actor, made[0])).toEqual({ ok: true });
    expect(await revokeApiToken(user.actor, made[0])).toEqual({ ok: false, errors: { _form: "notFound" } });
    expect(await createApiToken(user.actor, { name: "room again" })).toMatchObject({ ok: true });

    const audit = await db.auditLog.findMany({ where: { actorId: user.id, entityType: "api_token" } });
    expect(audit.map((a) => a.action).sort()).toEqual([
      "api_token.create",
      "api_token.create",
      "api_token.create",
      "api_token.create",
      "api_token.create",
      "api_token.create",
      "api_token.revoke",
    ]);
    expect(JSON.stringify(audit)).not.toMatch(/slod_pat_|token_hash|tokenHash/);
    const rows = await db.apiToken.findMany({ where: { userId: user.id } });
    expect(rows.every((r) => /^[0-9a-f]{64}$/.test(r.tokenHash))).toBe(true);
  });

  it("revokes a user's tokens when an admin suspends the account", async () => {
    const target = await account("suspend-me");
    const admin = await makeUser("admin", { role: "admin" });
    expect((await call(submissionsRoute.GET, { token: target.token })).status).toBe(200);
    expect(await setUserSuspended(admin.actor, target.actor.userId, true, "Terms violation")).toEqual({ ok: true });
    expect((await db.apiToken.findUniqueOrThrow({ where: { id: target.tokenId } })).revokedAt).not.toBeNull();
    expect((await call(submissionsRoute.GET, { token: target.token })).status).toBe(401);
  });
});

describe("responses match the OpenAPI document", () => {
  it("every response collected above conforms to the schema documented for its operation and status", () => {
    const doc = openApiDocument() as unknown as {
      paths: Record<string, Record<string, { responses: Record<string, { content?: Record<string, { schema: Json }> }> }>>;
      components: { schemas: Record<string, Json> };
    };
    expect(collected.length).toBeGreaterThan(20);
    const errors: string[] = [];
    const seen = new Set<string>();
    for (const r of collected) {
      const [method, path] = r.operation.split(" ") as [string, string];
      const documented = doc.paths[path]![method]!.responses[String(r.status)];
      // A status the operation does not document is itself a failure.
      if (!documented) {
        errors.push(`${r.operation} answered ${r.status}, which the document does not list`);
        continue;
      }
      seen.add(`${r.operation} ${r.status}`);
      const schema = documented.content?.["application/json"]?.schema;
      if (r.status === 204 || !schema) {
        if (r.body !== null && r.status === 204) errors.push(`${r.operation} 204 has a body`);
        continue;
      }
      errors.push(...conform(schema, r.body, `${r.operation} ${r.status}`, doc.components.schemas));
    }
    expect(errors).toEqual([]);
    // The happy path of every operation was exercised (the file operations need storage).
    const needsStorage = new Set([
      "post /submissions/{id}/files",
      "delete /submissions/{id}/files/{fileId}",
      "post /submissions/{id}/files/{fileId}/complete",
    ]);
    for (const operation of handlers.values()) {
      if (needsStorage.has(operation) && !isStorageConfigured()) continue;
      expect(
        [...seen].some((s) => s.startsWith(operation + " 2")),
        operation,
      ).toBe(true);
    }
  });
});
