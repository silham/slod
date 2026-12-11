import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { db } from "@/server/db";
import { getSitemapEntries } from "@/server/modules/catalogue/sitemap";
import { openApiDocument } from "@/server/api/openapi";
import * as index from "@/app/api/v1/route";
import * as datasets from "@/app/api/v1/datasets/route";
import * as dataset from "@/app/api/v1/datasets/[slug]/route";
import * as versions from "@/app/api/v1/datasets/[slug]/versions/route";
import * as search from "@/app/api/v1/search/route";
import * as categories from "@/app/api/v1/categories/route";
import * as sources from "@/app/api/v1/sources/route";
import * as source from "@/app/api/v1/sources/[slug]/route";
import * as contributors from "@/app/api/v1/contributors/route";
import * as collections from "@/app/api/v1/collections/route";
import * as statistics from "@/app/api/v1/statistics/route";
import * as catchAll from "@/app/api/v1/[...path]/route";

/**
 * The public API, called through its route handlers. Covers the published
 * scope (archived datasets, submissions, private sources and publications,
 * hidden contributors), the absence of personal or internal fields, and the
 * error envelope. Creates its own fixtures on the demo seed and removes them.
 */

type Json = Record<string, unknown>;

/** Which documented path each handler serves, to check its responses against the spec. */
const TEMPLATES = new Map<unknown, string>([
  [datasets.GET, "/datasets"],
  [dataset.GET, "/datasets/{slug}"],
  [versions.GET, "/datasets/{slug}/versions"],
  [search.GET, "/search"],
  [categories.GET, "/categories"],
  [sources.GET, "/sources"],
  [source.GET, "/sources/{slug}"],
  [contributors.GET, "/contributors"],
  [collections.GET, "/collections"],
  [statistics.GET, "/statistics"],
]);
type Handler = (request: NextRequest, ctx: never) => Promise<Response>;

let ip = 0;
/** Each call gets its own client address so the shared rate limiter never interferes, unless one is given. */
async function call(handler: unknown, path: string, opts: { params?: Json; ip?: string; method?: string } = {}) {
  const request = new NextRequest(`http://localhost/api/v1${path}`, {
    method: opts.method ?? "GET",
    headers: { "x-forwarded-for": opts.ip ?? `198.51.100.${++ip % 250}, 10.0.0.1` },
  });
  const res = await (handler as Handler)(request, { params: Promise.resolve(opts.params ?? {}) } as never);
  const body = (await res.json()) as Json;
  collected.push(body);
  responses.push({ template: TEMPLATES.get(handler) ?? null, status: res.status, body });
  return { status: res.status, headers: res.headers, body };
}
const collected: Json[] = [];
const responses: { template: string | null; status: number; body: Json }[] = [];

const TAG = `it-api-${Date.now()}`;
const ids = { privateSource: "", publicSource: "", privatePub: "", links: [] as string[], submitter: "" };
let published: { slug: string }[];
let archivedSlug: string;
let submissionSlugs: string[];
let hidden: { profileId: string; username: string; datasetSlug: string; wasPublic: boolean };
let banned: { userId: string; username: string; datasetSlug: string; wasBanned: boolean | null; wasPublic: boolean } | null = null;

beforeAll(async () => {
  published = await db.dataset.findMany({ where: { publicationStatus: "PUBLISHED" }, select: { slug: true } });
  const archived = await db.dataset.findFirst({ where: { publicationStatus: "ARCHIVED" }, select: { slug: true } });
  if (!archived || published.length < 2) throw new Error("Expected the demo seed (SEED_DEMO=true): published and archived datasets.");
  archivedSlug = archived.slug;

  // Submissions that never became datasets must not resolve, by id or by their proposed title.
  // One of this file's own, so a freshly seeded database has something to check.
  const submitter = await db.user.create({ data: { name: TAG, email: `${TAG}@example.test`, emailVerified: true } });
  ids.submitter = submitter.id;
  await db.submission.create({
    data: { type: "DIRECT_UPLOAD", kind: "NEW", submitterId: submitter.id, proposedMetadata: { title: `${TAG} unpublished` } },
  });
  const subs = await db.submission.findMany({ where: { datasetId: null }, select: { id: true, proposedMetadata: true }, take: 50 });
  submissionSlugs = subs.flatMap((s) => {
    const title = (s.proposedMetadata as { title?: unknown } | null)?.title;
    const fromTitle =
      typeof title === "string"
        ? title
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, "-")
            .replace(/^-+|-+$/g, "")
        : "";
    return [s.id, ...(fromTitle ? [fromTitle] : [])];
  });
  expect(submissionSlugs.length).toBeGreaterThan(0);

  // A published dataset whose contributor hides their profile.
  const target = await db.dataset.findFirst({
    where: { publicationStatus: "PUBLISHED" },
    orderBy: { slug: "asc" },
    select: { id: true, slug: true, contributor: { select: { id: true, username: true, isPublic: true } } },
  });
  hidden = {
    profileId: target!.contributor.id,
    username: target!.contributor.username,
    datasetSlug: target!.slug,
    wasPublic: target!.contributor.isPublic,
  };
  await db.contributorProfile.update({ where: { id: hidden.profileId }, data: { isPublic: false } });

  // A published dataset by another contributor, whose public profile belongs to a suspended account.
  const other = await db.dataset.findFirst({
    where: { publicationStatus: "PUBLISHED", contributorId: { not: hidden.profileId } },
    orderBy: { slug: "asc" },
    select: { slug: true, contributor: { select: { username: true, userId: true, isPublic: true, user: { select: { banned: true } } } } },
  });
  if (other) {
    banned = {
      userId: other.contributor.userId,
      username: other.contributor.username,
      datasetSlug: other.slug,
      wasBanned: other.contributor.user.banned,
      wasPublic: other.contributor.isPublic,
    };
    await db.contributorProfile.update({ where: { userId: banned.userId }, data: { isPublic: true } });
    await db.user.update({ where: { id: banned.userId }, data: { banned: true } });
  }

  // Provenance through a private source, and through a public source's private publication.
  const privateSource = await db.source.create({
    data: { slug: `${TAG}-private`, name: `${TAG} private source`, institutionType: "OTHER", isPublic: false },
  });
  const publicSource = await db.source.create({
    data: { slug: `${TAG}-public`, name: `${TAG} public source`, institutionType: "OTHER", isPublic: true },
  });
  const privatePub = await db.publication.create({
    data: {
      sourceId: publicSource.id,
      title: `${TAG} private publication`,
      url: "https://example.org/it-api-private.pdf",
      publicationType: "OTHER",
      isPublic: false,
    },
  });
  Object.assign(ids, { privateSource: privateSource.id, publicSource: publicSource.id, privatePub: privatePub.id });
  const links = await Promise.all([
    db.datasetSource.create({ data: { datasetId: target!.id, sourceId: privateSource.id, role: "REFERENCE" } }),
    db.datasetSource.create({
      data: { datasetId: target!.id, sourceId: publicSource.id, publicationId: privatePub.id, role: "REFERENCE" },
    }),
  ]);
  ids.links = links.map((l) => l.id);
});

afterAll(async () => {
  await db.datasetSource.deleteMany({ where: { id: { in: ids.links } } });
  await db.publication.deleteMany({ where: { id: { in: [ids.privatePub].filter(Boolean) } } });
  await db.source.deleteMany({ where: { id: { in: [ids.privateSource, ids.publicSource].filter(Boolean) } } });
  if (hidden) await db.contributorProfile.update({ where: { id: hidden.profileId }, data: { isPublic: hidden.wasPublic } });
  if (banned) {
    await db.user.update({ where: { id: banned.userId }, data: { banned: banned.wasBanned } });
    await db.contributorProfile.update({ where: { userId: banned.userId }, data: { isPublic: banned.wasPublic } });
  }
  if (ids.submitter) {
    await db.submission.deleteMany({ where: { submitterId: ids.submitter } });
    await db.user.delete({ where: { id: ids.submitter } });
  }
  await db.$disconnect();
});

const slugs = (body: Json) => (body.data as { slug: string }[]).map((d) => d.slug);

describe("API: datasets", () => {
  it("lists published datasets only, with page metadata and absolute links", async () => {
    const { status, body, headers } = await call(datasets.GET, "/datasets?pageSize=100");
    expect(status).toBe(200);
    expect(headers.get("access-control-allow-origin")).toBe("*");
    expect(headers.get("ratelimit-limit")).toMatch(/^\d+$/);
    expect(body.meta).toMatchObject({ page: 1, pageSize: 100, total: published.length });
    expect(slugs(body)).not.toContain(archivedSlug);
    const links = body.links as { self: string; next: string | null };
    expect(links.self).toMatch(/^https?:\/\/.+\/api\/v1\/datasets\?pageSize=100$/);
  });

  it("pages with next and prev links that carry the filters", async () => {
    const first = await call(datasets.GET, "/datasets?pageSize=1&sort=title");
    const links = first.body.links as { next: string; prev: string | null };
    expect(links.prev).toBeNull();
    expect(links.next).toContain("page=2");
    expect(links.next).toContain("sort=title");
    const second = await call(datasets.GET, "/datasets?pageSize=1&sort=title&page=2");
    expect(slugs(second.body)).not.toEqual(slugs(first.body));
  });

  it("applies the same filters and search as the /datasets page", async () => {
    const { body } = await call(datasets.GET, "/datasets?q=vegetab");
    expect(slugs(body)).toContain("sri-lanka-vegetable-prices");
    const byTitle = await call(datasets.GET, `/datasets?q=${encodeURIComponent(archivedSlug.replace(/-/g, " "))}`);
    expect(slugs(byTitle.body)).not.toContain(archivedSlug);
  });

  it("serves a published dataset and 404s archived, submitted and malformed slugs", async () => {
    const ok = await call(dataset.GET, `/datasets/${published[0]!.slug}`, { params: { slug: published[0]!.slug } });
    expect(ok.status).toBe(200);
    expect((ok.body.data as Json).slug).toBe(published[0]!.slug);

    for (const slug of [archivedSlug, ...submissionSlugs.filter((s) => !published.some((p) => p.slug === s))]) {
      const res = await call(dataset.GET, `/datasets/${slug}`, { params: { slug } });
      expect(res.status, slug).toBe(404);
      expect(res.body).toEqual({ error: { code: "not_found", message: expect.any(String) } });
    }
    const bad = await call(dataset.GET, "/datasets/Not_A_Slug", { params: { slug: "Not_A_Slug" } });
    expect(bad.status).toBe(404);
    const archivedVersions = await call(versions.GET, `/datasets/${archivedSlug}/versions`, { params: { slug: archivedSlug } });
    expect(archivedVersions.status).toBe(404);
  });

  it("drops private provenance and credits a hidden contributor by name only", async () => {
    const { body } = await call(dataset.GET, `/datasets/${hidden.datasetSlug}`, { params: { slug: hidden.datasetSlug } });
    const d = body.data as Json;
    const text = JSON.stringify(d);
    expect(text).not.toContain(`${TAG}-private`);
    expect(text).not.toContain("it-api-private.pdf");
    expect(text).not.toContain(`${TAG} private publication`);
    expect(text).toContain(`${TAG}-public`);
    expect(d.contributor).toMatchObject({ username: null, url: null, displayName: expect.any(String) });
    expect(text).not.toContain(`/contributors/${hidden.username}`);

    const list = await call(datasets.GET, "/datasets?pageSize=100");
    const card = (list.body.data as Json[]).find((c) => c.slug === hidden.datasetSlug)!;
    expect(card.contributor).toMatchObject({ username: null, url: null });
  });

  it("treats a suspended contributor like a hidden one, and never confirms either by filter", async () => {
    expect(banned, "the demo seed needs datasets by two contributors").not.toBeNull();
    const { body } = await call(dataset.GET, `/datasets/${banned!.datasetSlug}`, { params: { slug: banned!.datasetSlug } });
    expect((body.data as Json).contributor).toMatchObject({ username: null, url: null });
    for (const username of [hidden.username, banned!.username]) {
      const res = await call(datasets.GET, `/datasets?contributor=${username}`);
      expect(res.status, username).toBe(200);
      expect((res.body.meta as Json).total, username).toBe(0);
    }
    const list = await call(contributors.GET, "/contributors?pageSize=100");
    expect((list.body.data as { username: string }[]).map((r) => r.username)).not.toContain(banned!.username);
    expect((await getSitemapEntries()).map((e) => e.path)).not.toContain(`/contributors/${banned!.username}`);
  });

  it("lists a dataset's versions", async () => {
    const { status, body } = await call(versions.GET, `/datasets/${published[0]!.slug}/versions`, { params: { slug: published[0]!.slug } });
    expect(status).toBe(200);
    expect(Array.isArray(body.data)).toBe(true);
    expect((body.data as Json[]).length).toBeGreaterThan(0);
  });

  it("search requires q", async () => {
    expect((await call(search.GET, "/search")).status).toBe(400);
    const { status, body } = await call(search.GET, "/search?q=prices");
    expect(status).toBe(200);
    expect(slugs(body)).not.toContain(archivedSlug);
  });
});

describe("API: directories and statistics", () => {
  it("category counts cover published datasets only", async () => {
    const { body } = await call(categories.GET, "/categories");
    const total = (body.data as { datasetCount: number }[]).reduce((n, c) => n + c.datasetCount, 0);
    expect(total).toBe(published.length);
  });

  it("sources list and detail exclude private sources and publications", async () => {
    const { body } = await call(sources.GET, "/sources?pageSize=100");
    expect(slugs(body)).not.toContain(`${TAG}-private`);
    expect(slugs(body)).toContain(`${TAG}-public`);
    const priv = await call(source.GET, `/sources/${TAG}-private`, { params: { slug: `${TAG}-private` } });
    expect(priv.status).toBe(404);
    const pub = await call(source.GET, `/sources/${TAG}-public`, { params: { slug: `${TAG}-public` } });
    expect(pub.status).toBe(200);
    expect(JSON.stringify(pub.body)).not.toContain(`${TAG} private publication`);
  });

  it("contributors lists public profiles with published work only", async () => {
    const { body } = await call(contributors.GET, "/contributors?pageSize=100");
    const rows = body.data as { username: string; datasetCount: number }[];
    expect(rows.map((r) => r.username)).not.toContain(hidden.username);
    for (const r of rows) expect(r.datasetCount, r.username).toBeGreaterThan(0);
  });

  it("statistics count published records", async () => {
    const { body } = await call(statistics.GET, "/statistics");
    expect((body.data as Json).datasets).toBe(published.length);
  });

  it("collections are not available yet", async () => {
    const { status, body } = await call(collections.GET, "/collections");
    expect(status).toBe(501);
    expect((body.error as Json).code).toBe("not_implemented");
  });

  it("the index lists the endpoints", async () => {
    const { status, body } = await call(index.GET, "");
    expect(status).toBe(200);
    expect((body.data as { endpoints: string[] }).endpoints.length).toBeGreaterThan(5);
  });
});

describe("API: errors and limits", () => {
  it("rejects unknown, repeated and invalid parameters with details", async () => {
    const unknown = await call(datasets.GET, "/datasets?colour=red");
    expect(unknown.status).toBe(400);
    expect(unknown.body).toEqual({
      error: { code: "invalid_parameter", message: expect.any(String), details: [{ parameter: "colour", message: expect.any(String) }] },
    });
    const repeated = await call(datasets.GET, "/datasets?format=CSV&format=XLSX");
    expect((repeated.body.error as { details: { parameter: string }[] }).details[0]!.parameter).toBe("format");
    for (const query of [
      "pageSize=1000",
      "page=0",
      "page=501",
      "sort=popular",
      "verification=GOLD",
      "publishedFrom=yesterday",
      "sort=relevance",
    ]) {
      const res = await call(datasets.GET, `/datasets?${query}`);
      expect(res.status, query).toBe(400);
      expect(res.headers.get("cache-control")).toBe("no-store");
    }
    expect((await call(dataset.GET, `/datasets/x?full=1`, { params: { slug: "x" } })).status).toBe(400);
  });

  it("answers other methods with 405 and unknown paths with 404, in the envelope", async () => {
    const res = await call(datasets.POST, "/datasets", { method: "POST" });
    expect(res.status).toBe(405);
    expect(res.headers.get("allow")).toBe("GET, HEAD, OPTIONS");
    expect((res.body.error as Json).code).toBe("method_not_allowed");
    const missing = await call(catchAll.GET, "/nothing/here");
    expect(missing.status).toBe(404);
    expect((missing.body.error as Json).code).toBe("not_found");
  });

  it("limits each client and answers 429 with Retry-After", async () => {
    const before = process.env.API_RATE_LIMIT_PER_MINUTE;
    process.env.API_RATE_LIMIT_PER_MINUTE = "2";
    try {
      const client = "203.0.113.77";
      const a = await call(statistics.GET, "/statistics", { ip: client });
      const b = await call(statistics.GET, "/statistics", { ip: client });
      const c = await call(statistics.GET, "/statistics", { ip: client });
      // The window may roll over between calls; at most one 200 run per window.
      const statuses = [a.status, b.status, c.status];
      expect(statuses).toContain(429);
      const limited = [a, b, c].find((r) => r.status === 429)!;
      expect((limited.body.error as Json).code).toBe("rate_limited");
      expect(Number(limited.headers.get("retry-after"))).toBeGreaterThanOrEqual(0);
      expect(limited.headers.get("ratelimit-remaining")).toBe("0");
      // Another client is unaffected.
      expect((await call(statistics.GET, "/statistics", { ip: "203.0.113.78" })).status).toBe(200);
    } finally {
      if (before === undefined) delete process.env.API_RATE_LIMIT_PER_MINUTE;
      else process.env.API_RATE_LIMIT_PER_MINUTE = before;
    }
  });
});

/** Keys that must never appear in any API response, at any depth. */
const DENIED =
  /^(userId|user|accountId|passwordHash|sessionId|ipAddress|storageKey|submissionId|submission|reviewer|reviewerId|reviewNote|internalNotes|isPublic|discoveryStatus|banned|image|avatar)$/i;

function findDenied(value: unknown, path: string[] = []): string[] {
  if (Array.isArray(value)) return value.flatMap((v, i) => findDenied(v, [...path, String(i)]));
  if (!value || typeof value !== "object") return [];
  return Object.entries(value).flatMap(([key, v]) => {
    const here = [...path, key];
    // Institutions' published contact details are public; no other email is.
    const bad = DENIED.test(key) || (/email/i.test(key) && !path.includes("contact"));
    return [...(bad ? [here.join(".")] : []), ...findDenied(v, here)];
  });
}

describe("API: no personal or internal fields", () => {
  it("no response carries a denied key or an internal record id", async () => {
    // Make sure the richest responses are in the collection.
    for (const { slug } of published.slice(0, 5)) await call(dataset.GET, `/datasets/${slug}`, { params: { slug } });
    expect(collected.length).toBeGreaterThan(20);
    expect(collected.flatMap((body) => findDenied(body))).toEqual([]);

    const internalIds = [
      ...(await db.dataset.findMany({ select: { id: true } })).map((r) => r.id),
      ...(await db.user.findMany({ select: { id: true } })).map((r) => r.id),
      ...(await db.contributorProfile.findMany({ select: { id: true } })).map((r) => r.id),
    ];
    const all = JSON.stringify(collected);
    for (const id of internalIds) expect(all.includes(id), id).toBe(false);
  });
});

/** A small JSON Schema check covering what the spec uses: $ref, type unions, enum, formats, properties, items. */
function conform(schema: Json, value: unknown, at: string, schemas: Record<string, Json>): string[] {
  if (typeof schema.$ref === "string") return conform(schemas[schema.$ref.split("/").pop()!]!, value, at, schemas);
  const types = schema.type === undefined ? null : ([] as string[]).concat(schema.type as string | string[]);
  const actual =
    value === null
      ? "null"
      : Array.isArray(value)
        ? "array"
        : Number.isInteger(value)
          ? "integer"
          : typeof value === "number"
            ? "number"
            : typeof value;
  if (types && !types.includes(actual) && !(actual === "integer" && types.includes("number")))
    return [`${at}: ${actual}, expected ${types.join("|")}`];
  if (value === null) return [];
  const errors: string[] = [];
  if (Array.isArray(schema.enum) && !schema.enum.includes(value)) errors.push(`${at}: ${String(value)} not in enum`);
  if (typeof value === "string") {
    if (schema.format === "date" && !/^\d{4}-\d{2}-\d{2}$/.test(value)) errors.push(`${at}: not a date`);
    if (schema.format === "date-time" && Number.isNaN(Date.parse(value))) errors.push(`${at}: not a date-time`);
    if (schema.format === "uri" && !URL.canParse(value)) errors.push(`${at}: not a URI`);
  }
  if (actual === "array" && schema.items)
    (value as unknown[]).forEach((v, i) => errors.push(...conform(schema.items as Json, v, `${at}[${i}]`, schemas)));
  if (actual === "object" && schema.properties) {
    const props = schema.properties as Record<string, Json>;
    const obj = value as Json;
    for (const key of (schema.required as string[] | undefined) ?? []) if (!(key in obj)) errors.push(`${at}.${key}: missing`);
    for (const [key, v] of Object.entries(obj)) {
      if (props[key]) errors.push(...conform(props[key], v, `${at}.${key}`, schemas));
      else if (schema.additionalProperties === false) errors.push(`${at}.${key}: not in the spec`);
    }
  }
  return errors;
}

describe("API: responses match the OpenAPI document", () => {
  it("every response collected above conforms to the schema documented for its path and status", () => {
    const doc = openApiDocument() as unknown as {
      paths: Record<string, { get: { responses: Record<string, { content?: Record<string, { schema: Json }> }> } }>;
      components: { schemas: Record<string, Json> };
    };
    const schemas = doc.components.schemas;
    const checked = new Set<string>();
    const errors: string[] = [];
    for (const r of responses) {
      const documented = r.template
        ? doc.paths[r.template]!.get.responses[String(r.status)]?.content?.["application/json"]?.schema
        : undefined;
      // The index (/api/v1 itself) is not an endpoint path in the spec; its body is the ApiIndex schema.
      const index =
        r.template === null && r.status === 200
          ? {
              type: "object",
              required: ["data"],
              additionalProperties: false,
              properties: { data: { $ref: "#/components/schemas/ApiIndex" } },
            }
          : undefined;
      const schema = documented ?? index ?? (r.status >= 400 ? { $ref: "#/components/schemas/Error" } : undefined);
      expect(schema, `${r.template} ${r.status} is not documented`).toBeDefined();
      errors.push(...conform(schema!, r.body, `${r.template ?? "?"} ${r.status}`, schemas));
      if (r.status === 200 && r.template) checked.add(r.template);
    }
    expect(errors).toEqual([]);
    // Every endpoint with a 200 response was exercised.
    expect([...checked].sort()).toEqual([...TEMPLATES.values()].filter((t) => t !== "/collections").sort());
  });
});

describe("sitemap", () => {
  it("lists published records only", async () => {
    const paths = (await getSitemapEntries()).map((e) => e.path);
    expect(paths).toContain("/");
    expect(paths).toContain(`/datasets/${published[0]!.slug}`);
    expect(paths.filter((p) => p.startsWith("/datasets/"))).toHaveLength(published.length);
    expect(paths).not.toContain(`/datasets/${archivedSlug}`);
    expect(paths).not.toContain(`/sources/${TAG}-private`);
    expect(paths).toContain(`/sources/${TAG}-public`);
    expect(paths).not.toContain(`/contributors/${hidden.username}`);
    for (const p of paths) expect(p).not.toMatch(/^\/(admin|dashboard|submit|api)/);
    expect(new Set(paths).size).toBe(paths.length);
  });
});
