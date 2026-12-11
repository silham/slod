import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Actor } from "@/server/authz/policy";
import { db } from "@/server/db";
import { getCatalogueStats, getSourceBySlug, listSources } from "@/server/modules/catalogue/queries";
import {
  createSubmission,
  createUpdateSubmission,
  deleteDraft,
  getOwnSubmission,
  getOwnWorkspaceCounts,
  listOwnSubmissions,
  saveDatasetDraft,
  saveSuggestionDraft,
  setRepositoryUrl,
  submitSubmission,
} from "@/server/modules/contributions/service";
import { parseDiscoveryParams } from "@/server/modules/discovery/params";
import { searchDatasets } from "@/server/modules/discovery/search";

/**
 * Contribution service: ownership, validation, workflow, job enqueueing and
 * the guarantee that no submission (in any status) reaches public surfaces.
 * Creates its own users; everything is removed afterwards.
 */

const TAG = `it-contrib-${Date.now()}`;
const publicResolver = async () => ["93.184.216.34"];
const privateResolver = async () => ["10.0.0.7"];

let alice: NonNullable<Actor>;
let bob: NonNullable<Actor>;
let unverified: NonNullable<Actor>;
let categoryId: string;
let publicSourceId: string;

async function makeUser(key: string, verified = true): Promise<NonNullable<Actor>> {
  const user = await db.user.create({
    data: {
      name: `${TAG} ${key}`,
      email: `${TAG}-${key}@example.test`,
      emailVerified: verified,
      profile: { create: { username: `${TAG}-${key}`, displayName: `${TAG} ${key}` } },
    },
  });
  return { userId: user.id, role: "contributor", emailVerified: verified, banned: false };
}

const validProposal = () => ({
  title: `${TAG} Rainfall by district`,
  summary: "Monthly rainfall totals for each district of Sri Lanka.",
  description: "Monthly rainfall totals, compiled from published bulletins, for every district from 2010 onward.",
  categoryId,
  licenseId: "CC-BY-4.0",
  keywords: ["rainfall", "climate"],
  sources: [{ sourceId: publicSourceId, pageReference: "p. 12" }],
});

beforeAll(async () => {
  [alice, bob, unverified] = await Promise.all([makeUser("alice"), makeUser("bob"), makeUser("unverified", false)]);
  const category = await db.category.findFirst({ where: { parentId: null, isActive: true }, select: { id: true } });
  const source = await db.source.findFirst({ where: { isPublic: true }, select: { id: true } });
  if (!category || !source) throw new Error("Expected seeded categories and at least one public source (SEED_DEMO=true).");
  categoryId = category.id;
  publicSourceId = source.id;
});

afterAll(async () => {
  const userIds = [alice, bob, unverified].filter(Boolean).map((u) => u.userId);
  const subs = await db.submission.findMany({
    where: { submitterId: { in: userIds } },
    select: { id: true, suggestedSourceId: true, suggestedPublicationId: true },
  });
  await db.job.deleteMany({ where: { type: "repo.inspect", OR: userIds.map((id) => ({ payload: { path: ["userId"], equals: id } })) } });
  await db.auditLog.deleteMany({ where: { actorId: { in: userIds } } });
  await db.submission.deleteMany({ where: { submitterId: { in: userIds } } });
  const pubIds = subs.map((s) => s.suggestedPublicationId).filter((x): x is string => Boolean(x));
  const srcIds = subs.map((s) => s.suggestedSourceId).filter((x): x is string => Boolean(x));
  await db.publication.deleteMany({ where: { OR: [{ id: { in: pubIds } }, { sourceId: { in: srcIds } }] } });
  await db.source.deleteMany({ where: { id: { in: srcIds } } });
  await db.user.deleteMany({ where: { id: { in: userIds } } });
  await db.$disconnect();
});

describe("ownership", () => {
  it("only the submitter can read, edit or submit a submission", async () => {
    const created = await createSubmission(alice, "EXTERNAL_REPOSITORY");
    expect(created.ok).toBe(true);
    const id = (created as { id: string }).id;

    expect(await getOwnSubmission(alice, id)).not.toBeNull();
    expect(await getOwnSubmission(bob, id)).toBeNull();
    expect(await getOwnSubmission(null, id)).toBeNull();
    expect(await saveDatasetDraft(bob, id, { title: "hijack" })).toEqual({ ok: false, errors: { _form: "notFound" } });
    expect(await submitSubmission(bob, id)).toEqual({ ok: false, errors: { _form: "notFound" } });
    expect(await setRepositoryUrl(bob, id, "https://zenodo.org/records/1", { resolver: publicResolver })).toEqual({
      ok: false,
      errors: { _form: "notFound" },
    });
    expect(await deleteDraft(bob, id)).toEqual({ ok: false, errors: { _form: "notFound" } });
    expect((await listOwnSubmissions(bob)).map((s) => s.id)).not.toContain(id);
  });

  it("workspace counts only include the actor's own submissions", async () => {
    const before = { alice: await getOwnWorkspaceCounts(alice), bob: await getOwnWorkspaceCounts(bob) };
    await createSubmission(alice, "EXTERNAL_REPOSITORY");
    expect((await getOwnWorkspaceCounts(alice)).drafts).toBe(before.alice.drafts + 1);
    expect(await getOwnWorkspaceCounts(bob)).toEqual(before.bob);
    expect(await getOwnWorkspaceCounts(null)).toEqual({ published: 0, inReview: 0, needsChanges: 0, drafts: 0 });
  });

  it("unverified and anonymous users cannot create submissions", async () => {
    expect(await createSubmission(unverified, "EXTERNAL_REPOSITORY")).toEqual({ ok: false, errors: { _form: "forbidden" } });
    expect(await createSubmission(null, "EXTERNAL_REPOSITORY")).toEqual({ ok: false, errors: { _form: "forbidden" } });
  });

  it("malformed ids are treated as not found", async () => {
    expect(await getOwnSubmission(alice, "../../etc")).toBeNull();
    expect(await submitSubmission(alice, "not-a-uuid")).toEqual({ ok: false, errors: { _form: "notFound" } });
  });
});

describe("drafts and submit", () => {
  it("rejects malformed draft values but accepts partial drafts", async () => {
    const { id } = (await createSubmission(alice, "EXTERNAL_REPOSITORY")) as { id: string };
    expect(await saveDatasetDraft(alice, id, { title: "Ok title" })).toEqual({ ok: true });
    const bad = await saveDatasetDraft(alice, id, { licenseUrl: "javascript:alert(1)", licenseId: "made-up" });
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(Object.keys(bad.errors).sort()).toEqual(["licenseId", "licenseUrl"]);
  });

  it("submit enforces required metadata, licence and source rules", async () => {
    const { id } = (await createSubmission(alice, "EXTERNAL_REPOSITORY")) as { id: string };
    await saveDatasetDraft(alice, id, { title: "Only a title" });
    const res = await submitSubmission(alice, id);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.errors).toMatchObject({ summary: expect.any(String), categoryId: expect.any(String), licenseId: "required" });

    await saveDatasetDraft(alice, id, { ...validProposal(), licenseId: "unknown", sources: [] });
    const res2 = await submitSubmission(alice, id);
    expect(res2.ok).toBe(false);
    if (!res2.ok) expect(res2.errors).toMatchObject({ redistributionNotes: "unknownLicenseNeedsNote", sources: "sourceOrNotApplicable" });
  });

  it("an external repository submission needs its URL", async () => {
    const { id } = (await createSubmission(alice, "EXTERNAL_REPOSITORY")) as { id: string };
    await saveDatasetDraft(alice, id, validProposal());
    expect(await submitSubmission(alice, id)).toEqual({ ok: false, errors: { repositoryUrl: "repositoryRequired" } });
  });

  it("submits, audits, and locks the submission", async () => {
    const { id } = (await createSubmission(alice, "EXTERNAL_REPOSITORY")) as { id: string };
    await saveDatasetDraft(alice, id, validProposal());
    await setRepositoryUrl(alice, id, "https://zenodo.org/records/10337741", { resolver: publicResolver });
    expect(await submitSubmission(alice, id)).toEqual({ ok: true });

    const row = await db.submission.findUniqueOrThrow({ where: { id } });
    expect(row.status).toBe("SUBMITTED");
    expect(row.submittedAt).not.toBeNull();
    const audit = await db.auditLog.findFirst({ where: { entityId: id, action: "submission.submit" } });
    expect(audit?.actorId).toBe(alice.userId);

    expect(await submitSubmission(alice, id)).toEqual({ ok: false, errors: { _form: "notEditable" } });
    expect(await saveDatasetDraft(alice, id, { title: "Changed after submit" })).toEqual({ ok: false, errors: { _form: "notEditable" } });
    expect(await deleteDraft(alice, id)).toEqual({ ok: false, errors: { _form: "notDeletable" } });
  });

  it("only never-submitted drafts can be deleted", async () => {
    const { id } = (await createSubmission(alice, "DIRECT_UPLOAD")) as { id: string };
    expect(await deleteDraft(alice, id)).toEqual({ ok: true });
    expect(await getOwnSubmission(alice, id)).toBeNull();
  });

  it("a direct upload needs an accepted file", async () => {
    const { id } = (await createSubmission(alice, "DIRECT_UPLOAD")) as { id: string };
    await saveDatasetDraft(alice, id, validProposal());
    expect(await submitSubmission(alice, id)).toEqual({ ok: false, errors: { files: "needsAcceptedFile" } });
  });
});

describe("repository URL", () => {
  it("rejects URLs that resolve to private addresses, without queueing work", async () => {
    const { id } = (await createSubmission(alice, "EXTERNAL_REPOSITORY")) as { id: string };
    expect(await setRepositoryUrl(alice, id, "https://sneaky.example.org/", { resolver: privateResolver })).toEqual({
      ok: false,
      errors: { repositoryUrl: "private_address" },
    });
    expect(await setRepositoryUrl(alice, id, "http://169.254.169.254/", { resolver: publicResolver })).toEqual({
      ok: false,
      errors: { repositoryUrl: "private_address" },
    });
    expect(await db.job.count({ where: { payload: { path: ["submissionId"], equals: id } } })).toBe(0);
  });

  it("queues one inspection per new URL, in the same transaction as the update", async () => {
    const { id } = (await createSubmission(alice, "EXTERNAL_REPOSITORY")) as { id: string };
    const url = "https://huggingface.co/datasets/stanfordnlp/imdb";
    expect(await setRepositoryUrl(alice, id, url, { resolver: publicResolver })).toEqual({ ok: true });
    expect(await setRepositoryUrl(alice, id, url, { resolver: publicResolver })).toEqual({ ok: true }); // no-op
    const jobs = await db.job.findMany({ where: { payload: { path: ["submissionId"], equals: id } } });
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({ type: "repo.inspect", status: "QUEUED", payload: { submissionId: id, url, userId: alice.userId } });
    const row = await db.submission.findUniqueOrThrow({ where: { id } });
    expect(row).toMatchObject({ inspectionStatus: "PENDING", inspectedUrl: url, detectedProvider: "HUGGING_FACE" });
  });
});

describe("government source suggestions", () => {
  it("creates private DISCOVERED records that stay off public pages", async () => {
    const { id } = (await createSubmission(alice, "GOVERNMENT_SOURCE")) as { id: string };
    expect(
      await saveSuggestionDraft(alice, id, {
        kind: "PUBLICATION",
        institutionName: `${TAG} Department of Examples`,
        institutionWebsite: "https://www.example.gov.lk/",
        institutionType: "GOVERNMENT_DEPARTMENT",
        publicationTitle: `${TAG} Annual Report 2024`,
        publicationUrl: "https://www.example.gov.lk/annual-2024.pdf",
        publicationType: "ANNUAL_REPORT",
        publicationYear: 2024,
      }),
    ).toEqual({ ok: true });
    expect(await submitSubmission(alice, id)).toEqual({ ok: true });

    const row = await db.submission.findUniqueOrThrow({
      where: { id },
      include: { suggestedSource: true, suggestedPublication: true },
    });
    expect(row.status).toBe("SUBMITTED");
    expect(row.suggestedSource).toMatchObject({ isPublic: false, discoveryStatus: "DISCOVERED" });
    expect(row.suggestedPublication).toMatchObject({ isPublic: false, discoveryStatus: "DISCOVERED", sourceId: row.suggestedSourceId });
    expect(await getSourceBySlug(row.suggestedSource!.slug)).toBeNull();
    expect((await listSources()).map((s) => s.slug)).not.toContain(row.suggestedSource!.slug);
  });

  it("requires institution details unless an existing source is chosen", async () => {
    const { id } = (await createSubmission(alice, "GOVERNMENT_SOURCE")) as { id: string };
    await saveSuggestionDraft(alice, id, { kind: "INSTITUTION" });
    const res = await submitSubmission(alice, id);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(Object.keys(res.errors).sort()).toEqual(["institutionName", "institutionType", "institutionWebsite"]);
  });
});

describe("update submissions", () => {
  it("prefill from the live dataset and leave it untouched", async () => {
    const dataset = await db.dataset.findFirst({
      where: { publicationStatus: "PUBLISHED" },
      select: { id: true, title: true, updatedAt: true, contributorId: true },
    });
    if (!dataset) throw new Error("Expected a published demo dataset");
    // Not the contributor: refused.
    expect(await createUpdateSubmission(alice, dataset.id)).toEqual({ ok: false, errors: { _form: "notFound" } });

    const owner = await db.contributorProfile.findUniqueOrThrow({ where: { id: dataset.contributorId }, select: { userId: true } });
    const ownerActor: NonNullable<Actor> = { userId: owner.userId, role: "contributor", emailVerified: true, banned: false };
    const first = await createUpdateSubmission(ownerActor, dataset.id);
    const again = await createUpdateSubmission(ownerActor, dataset.id);
    expect(first.ok && again.ok).toBe(true);
    const sid = (first as { id: string }).id;
    expect((again as { id: string }).id).toBe(sid); // re-uses the open update
    try {
      const sub = await db.submission.findUniqueOrThrow({ where: { id: sid } });
      expect(sub).toMatchObject({ kind: "UPDATE", datasetId: dataset.id, status: "DRAFT" });
      expect((sub.proposedMetadata as { title?: string }).title).toBe(dataset.title);
      await saveDatasetDraft(ownerActor, sid, { ...(sub.proposedMetadata as object), title: `${TAG} proposed new title` });
      const live = await db.dataset.findUniqueOrThrow({ where: { id: dataset.id }, select: { title: true, updatedAt: true } });
      expect(live.title).toBe(dataset.title);
      expect(live.updatedAt).toEqual(dataset.updatedAt);
    } finally {
      await db.submission.delete({ where: { id: sid } });
    }
  });
});

describe("public surfaces", () => {
  it("no submission in any status is visible in search or statistics", async () => {
    const before = await getCatalogueStats();
    const statuses = ["DRAFT", "SUBMITTED", "UNDER_REVIEW", "NEEDS_CHANGES", "APPROVED", "REJECTED", "ARCHIVED"] as const;
    for (const status of statuses) {
      await db.submission.create({
        data: {
          type: "EXTERNAL_REPOSITORY",
          status,
          submitterId: bob.userId,
          proposedMetadata: { ...validProposal(), title: `${TAG} zyxqpublicity ${status}` },
        },
      });
    }
    const results = await searchDatasets(parseDiscoveryParams({ q: "zyxqpublicity" }));
    expect(results.total).toBe(0);
    expect(await getCatalogueStats()).toEqual(before);
  });
});

describe("rate limits", () => {
  it("caps submissions created per day", async () => {
    const carol = await makeUser("carol");
    try {
      for (let i = 0; i < 20; i++) expect((await createSubmission(carol, "DIRECT_UPLOAD")).ok).toBe(true);
      expect(await createSubmission(carol, "DIRECT_UPLOAD")).toEqual({ ok: false, errors: { _form: "rateLimited" } });
    } finally {
      await db.submission.deleteMany({ where: { submitterId: carol.userId } });
      await db.user.delete({ where: { id: carol.userId } });
    }
  });
});
