import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Actor } from "@/server/authz/policy";
import { db } from "@/server/db";
import { getPublishedDataset } from "@/server/modules/catalogue/queries";
import {
  createSubmission,
  createUpdateSubmission,
  getOwnSubmission,
  getSubmissionTimeline,
  saveDatasetDraft,
  saveSuggestionDraft,
  submitSubmission,
} from "@/server/modules/contributions/service";
import { REVIEW_CHECKLIST, SUGGESTION_CHECKLIST } from "@/server/modules/review/checklist";
import { decide, startReview } from "@/server/modules/review/decide";
import { NextRequest } from "next/server";
import { GET as outbound } from "@/app/api/out/[kind]/[id]/route";
import { getReviewSubmission, listReviewQueue } from "@/server/modules/review/queue";

/**
 * Review workflow: who may decide, what each decision does, and that
 * approval builds the catalogue records in one transaction. Creates its own
 * users and removes everything (datasets included) afterwards.
 */

const TAG = `it-review-${Date.now()}`;

let alice: NonNullable<Actor>; // contributor
let carol: NonNullable<Actor>; // second contributor
let rita: NonNullable<Actor>; // reviewer
let eddie: NonNullable<Actor>; // editor: may publish
let dave: NonNullable<Actor>; // third contributor (keeps each user under the daily submit limit)
let lena: NonNullable<Actor>; // fourth contributor: several sources and other platforms
let categoryId: string;
let publicSourceId: string;

async function makeUser(key: string, role: NonNullable<Actor>["role"]): Promise<NonNullable<Actor>> {
  const user = await db.user.create({
    data: {
      name: `${TAG} ${key}`,
      email: `${TAG}-${key}@example.test`,
      emailVerified: true,
      role,
      profile: { create: { username: `${TAG}-${key}`, displayName: `${TAG} ${key}` } },
    },
  });
  return { userId: user.id, role, emailVerified: true, banned: false };
}

const proposal = (over: Record<string, unknown> = {}) => ({
  title: `${TAG} Paddy yields by district`,
  summary: "Seasonal paddy yields for each district of Sri Lanka.",
  description: "Seasonal paddy yields (Yala and Maha), compiled from published statistical reports, for every district.",
  categoryId,
  licenseId: "CC-BY-4.0",
  keywords: ["paddy", "agriculture"],
  sources: [{ sourceId: publicSourceId, pageReference: "p. 4" }],
  ...over,
});

const allPassed = (keys: readonly string[]) => Object.fromEntries(keys.map((k) => [k, { passed: true }]));

/** A submitted external-repository submission by `who`, with a worker inspection already recorded. */
async function submittedRepo(who: NonNullable<Actor>, over: Record<string, unknown> = {}) {
  const { id } = (await createSubmission(who, "EXTERNAL_REPOSITORY")) as { id: string };
  expect(await saveDatasetDraft(who, id, proposal(over))).toEqual({ ok: true });
  const url = `https://zenodo.org/records/${Math.floor(Math.random() * 1e9)}`;
  await db.submission.update({
    where: { id },
    data: {
      repositoryUrl: url,
      detectedProvider: "ZENODO",
      inspectionStatus: "SUCCEEDED",
      inspectedUrl: url,
      inspectedAt: new Date(),
      retrievedMetadata: {
        external_id: "123",
        files: [
          { name: "yields.csv", size: 2048, url: "https://zenodo.org/records/1/files/yields.csv" },
          { name: "README", size: 10, url: "https://zenodo.org/records/1/files/README" },
        ],
      },
    },
  });
  expect(await submitSubmission(who, id)).toEqual({ ok: true });
  return id;
}

beforeAll(async () => {
  [alice, carol, rita, eddie, dave, lena] = await Promise.all([
    makeUser("alice", "contributor"),
    makeUser("carol", "contributor"),
    makeUser("rita", "reviewer"),
    makeUser("eddie", "editor"),
    makeUser("dave", "contributor"),
    makeUser("lena", "contributor"),
  ]);
  const category = await db.category.findFirst({ where: { parentId: null, isActive: true }, select: { id: true } });
  const source = await db.source.findFirst({ where: { isPublic: true }, select: { id: true } });
  if (!category || !source) throw new Error("Expected seeded categories and at least one public source (SEED_DEMO=true).");
  categoryId = category.id;
  publicSourceId = source.id;
});

afterAll(async () => {
  const userIds = [alice, carol, rita, eddie, dave, lena].filter(Boolean).map((u) => u.userId);
  const datasets = await db.dataset.findMany({ where: { contributor: { userId: { in: userIds } } }, select: { id: true } });
  const subs = await db.submission.findMany({
    where: { submitterId: { in: userIds } },
    select: { suggestedSourceId: true, suggestedPublicationId: true },
  });
  // Sources and publications this file created: by the tag in their names.
  const tagged = await db.source.findMany({ where: { name: { contains: TAG } }, select: { id: true } });
  const srcIds = [...subs.map((s) => s.suggestedSourceId), ...tagged.map((s) => s.id)].filter((x): x is string => Boolean(x));
  const pubIds = subs.map((s) => s.suggestedPublicationId).filter((x): x is string => Boolean(x));

  const runs = await db.validationRun.findMany({ where: { datasetId: { in: datasets.map((d) => d.id) } }, select: { id: true } });
  for (const run of runs) await db.job.deleteMany({ where: { type: "dataset.validate", payload: { path: ["runId"], equals: run.id } } });
  await db.auditLog.deleteMany({ where: { OR: [{ actorId: { in: userIds } }, { entityId: { in: datasets.map((d) => d.id) } }] } });
  await db.dataset.deleteMany({ where: { id: { in: datasets.map((d) => d.id) } } });
  await db.submission.deleteMany({ where: { submitterId: { in: userIds } } });
  await db.publication.deleteMany({
    where: { OR: [{ id: { in: pubIds } }, { sourceId: { in: srcIds } }, { title: { contains: TAG } }] },
  });
  await db.source.deleteMany({ where: { id: { in: srcIds } } });
  await db.user.deleteMany({ where: { id: { in: userIds } } });
  await db.$disconnect();
});

describe("who may decide", () => {
  it("contributors and anonymous users cannot review; nobody reviews their own submission", async () => {
    const id = await submittedRepo(alice);
    const note = { decision: "REJECT", publicNote: "Not in scope." };
    expect(await decide(carol, id, note)).toEqual({ ok: false, errors: { _form: "notFound" } });
    expect(await decide(null, id, note)).toEqual({ ok: false, errors: { _form: "notFound" } });
    expect(await getReviewSubmission(carol, id)).toBeNull();
    expect((await listReviewQueue(carol)).items).toEqual([]);

    const ritaOwn = await submittedRepo(rita);
    expect(await decide(rita, ritaOwn, note)).toEqual({ ok: false, errors: { _form: "ownSubmission" } });
    expect(await startReview(rita, ritaOwn)).toEqual({ ok: false, errors: { _form: "ownSubmission" } });
    // Visible in the queue, marked as the reviewer's own.
    const own = (await listReviewQueue(rita)).items.find((i) => i.id === ritaOwn);
    expect(own?.mine).toBe(true);
  });

  it("drafts are invisible to reviewers", async () => {
    const { id } = (await createSubmission(alice, "EXTERNAL_REPOSITORY")) as { id: string };
    expect(await getReviewSubmission(rita, id)).toBeNull();
    expect(await decide(rita, id, { decision: "REJECT", publicNote: "x" })).toEqual({ ok: false, errors: { _form: "notFound" } });
    expect((await listReviewQueue(rita, { filter: "all" })).items.map((i) => i.id)).not.toContain(id);
  });

  it("every decision but a comment needs a note for the contributor", async () => {
    const id = await submittedRepo(alice);
    expect(await decide(rita, id, { decision: "REQUEST_CHANGES" })).toEqual({ ok: false, errors: { publicNote: "noteRequired" } });
    expect(await decide(rita, id, { decision: "COMMENT" })).toEqual({ ok: false, errors: { internalNote: "noteRequired" } });
  });
});

describe("request changes and reject", () => {
  it("request changes: contributor sees the note and timeline, never the internal note", async () => {
    const id = await submittedRepo(alice);
    expect(await startReview(rita, id)).toEqual({ ok: true });
    const res = await decide(rita, id, {
      decision: "REQUEST_CHANGES",
      publicNote: "Please add the publication page reference.",
      internalNote: `${TAG} secret staff remark`,
    });
    expect(res).toEqual({ ok: true, status: "NEEDS_CHANGES" });

    const own = await getOwnSubmission(alice, id);
    expect(own?.status).toBe("NEEDS_CHANGES");
    expect(own?.decisionNote).toBe("Please add the publication page reference.");
    expect(JSON.stringify(own)).not.toContain("secret staff remark");
    const timeline = (await getSubmissionTimeline(alice, id)).map((e) => e.event);
    expect(timeline).toEqual(["create", "submit", "start_review", "request_changes"]);

    const staff = await getReviewSubmission(rita, id);
    expect(staff?.submission.reviews.at(-1)?.internalNote).toBe(`${TAG} secret staff remark`);

    // Audit rows were written with the change.
    const actions = (await db.auditLog.findMany({ where: { entityId: id }, select: { action: true } })).map((a) => a.action);
    expect(actions).toEqual(expect.arrayContaining(["submission.start_review", "submission.request_changes"]));

    // The contributor can edit and resubmit; the reviewer cannot decide meanwhile.
    expect(await decide(rita, id, { decision: "REJECT", publicNote: "x" })).toEqual({ ok: false, errors: { _form: "notReviewable" } });
    expect(await saveDatasetDraft(alice, id, proposal({ sources: [{ sourceId: publicSourceId, pageReference: "p. 9" }] }))).toEqual({
      ok: true,
    });
    expect(await submitSubmission(alice, id)).toEqual({ ok: true });
  });

  it("a decided submission cannot be decided again", async () => {
    const id = await submittedRepo(alice);
    expect(await decide(rita, id, { decision: "REJECT", publicNote: "Duplicate of an existing record." })).toEqual({
      ok: true,
      status: "REJECTED",
    });
    expect(await decide(rita, id, { decision: "REJECT", publicNote: "again" })).toEqual({ ok: false, errors: { _form: "notReviewable" } });
    const reviews = await db.submissionReview.count({ where: { submissionId: id } });
    expect(reviews).toBe(1);
  });
});

describe("approve a new dataset", () => {
  let datasetId: string;
  let slug: string;

  it("refuses until the checklist passes, a level is chosen and free-text sources are resolved; nothing is half-written", async () => {
    const id = await submittedRepo(alice, {
      sources: [
        {
          name: `${TAG} Department of Agriculture`,
          publicationTitle: "Paddy statistics",
          publicationUrl: "https://doa.example.lk/paddy.pdf",
        },
      ],
    });

    // Reviewers review; publishing is an editor's decision (spec §12).
    expect(await decide(rita, id, { decision: "APPROVE", publicNote: "Looks good." })).toEqual({
      ok: false,
      errors: { _form: "approveNeedsEditor" },
    });
    const missing = await decide(eddie, id, { decision: "APPROVE", publicNote: "Looks good." });
    expect(missing.ok).toBe(false);
    if (!missing.ok) {
      expect(missing.errors.verificationLevel).toBe("required");
      expect(Object.keys(missing.errors).filter((k) => k.startsWith("checklist."))).toHaveLength(REVIEW_CHECKLIST.length);
    }

    const unresolved = await decide(eddie, id, {
      decision: "APPROVE",
      publicNote: "Looks good.",
      checklist: allPassed(REVIEW_CHECKLIST),
      verificationLevel: "METADATA_REVIEWED",
    });
    expect(unresolved).toEqual({ ok: false, errors: { "sources.0.source": "sourceUnresolved" } });
    // The failed approval rolled back completely.
    expect(await db.submissionReview.count({ where: { submissionId: id } })).toBe(0);
    expect((await db.submission.findUniqueOrThrow({ where: { id } })).status).toBe("SUBMITTED");
    expect(await db.dataset.count({ where: { title: proposal().title } })).toBe(0);

    const view = await getReviewSubmission(rita, id);
    expect(view?.resolution).toEqual([expect.objectContaining({ index: 0, needsSource: true, needsPublicationType: true })]);

    const ok = await decide(eddie, id, {
      decision: "APPROVE",
      publicNote: "Metadata checked against the source report.",
      internalNote: "Verified page numbers.",
      checklist: allPassed(REVIEW_CHECKLIST),
      verificationLevel: "METADATA_REVIEWED",
      sources: [
        {
          index: 0,
          newSource: { name: `${TAG} Department of Agriculture`, acronym: "DOA", institutionType: "GOVERNMENT_DEPARTMENT" },
          publicationType: "STATISTICAL_BULLETIN",
        },
      ],
    });
    expect(ok).toMatchObject({ ok: true, status: "APPROVED", datasetSlug: expect.any(String) });
    slug = (ok as { datasetSlug: string }).datasetSlug;

    const dataset = await db.dataset.findUniqueOrThrow({
      where: { slug },
      include: {
        versions: true,
        verificationRecords: true,
        distributions: true,
        sources: { include: { source: true, publication: true } },
      },
    });
    datasetId = dataset.id;
    expect(dataset).toMatchObject({
      publicationStatus: "PUBLISHED",
      verificationLevel: "METADATA_REVIEWED",
      version: "1.0.0",
      hostingProvider: "ZENODO",
      repositoryExternalId: "123",
    });
    expect(dataset.versions.map((v) => [v.version, v.submissionId])).toEqual([["1.0.0", id]]);
    expect(dataset.verificationRecords).toHaveLength(1);
    expect(dataset.verificationRecords[0]?.rationale).toBe("Metadata checked against the source report.");
    // Only files whose format is readable from the name become distributions.
    expect(dataset.distributions.map((d) => [d.title, d.format])).toEqual([["yields.csv", "CSV"]]);
    expect(dataset.sources).toHaveLength(1);
    expect(dataset.sources[0]?.source).toMatchObject({ isPublic: true, discoveryStatus: "APPROVED", acronym: "DOA" });
    expect(dataset.sources[0]?.publication).toMatchObject({ isPublic: true, url: "https://doa.example.lk/paddy.pdf" });

    const sub = await db.submission.findUniqueOrThrow({ where: { id } });
    expect(sub).toMatchObject({ status: "APPROVED", datasetId: dataset.id, decisionNote: "Metadata checked against the source report." });
    const actions = (await db.auditLog.findMany({ where: { OR: [{ entityId: id }, { entityId: dataset.id }] } })).map((a) => a.action);
    expect(actions).toEqual(expect.arrayContaining(["submission.start_review", "submission.approve", "dataset.publish"]));

    // Approval queues automated validation of the new record, with its job, in the same transaction.
    const runs = await db.validationRun.findMany({ where: { datasetId: dataset.id } });
    // (A dev worker sharing this database may already have picked it up, so the status is not asserted.)
    expect(runs).toEqual([expect.objectContaining({ kind: "AUTOMATED", datasetVersion: "1.0.0" })]);
    expect(await db.job.count({ where: { type: "dataset.validate", payload: { path: ["runId"], equals: runs[0]!.id } } })).toBe(1);

    // Public now.
    expect((await getPublishedDataset(slug))?.title).toBe(proposal().title);
    expect((await getSubmissionTimeline(alice, id)).map((e) => e.event)).toEqual(["create", "submit", "start_review", "approve"]);
  });

  it("an update leaves the live record alone until it is approved", async () => {
    const created = await createUpdateSubmission(alice, datasetId);
    expect(created.ok).toBe(true);
    const id = (created as { id: string }).id;
    const draft = (await db.submission.findUniqueOrThrow({ where: { id } })).proposedMetadata as Record<string, unknown>;
    expect(await saveDatasetDraft(alice, id, { ...draft, title: `${TAG} Paddy yields by district, 2010–2024` })).toEqual({ ok: true });
    expect(await submitSubmission(alice, id)).toEqual({ ok: true });
    expect((await db.dataset.findUniqueOrThrow({ where: { id: datasetId } })).title).toBe(proposal().title);

    const view = await getReviewSubmission(rita, id);
    expect(view?.current?.title).toBe(proposal().title);
    expect(view?.proposal?.title).toBe(`${TAG} Paddy yields by district, 2010–2024`);

    const res = await decide(eddie, id, { decision: "APPROVE", publicNote: "Title clarified.", checklist: allPassed(REVIEW_CHECKLIST) });
    expect(res).toEqual({ ok: true, status: "APPROVED", datasetSlug: slug });
    const after = await db.dataset.findUniqueOrThrow({ where: { id: datasetId }, include: { versions: true, sources: true } });
    expect(after.title).toBe(`${TAG} Paddy yields by district, 2010–2024`);
    expect(after.version).toBe("1.1.0");
    expect(after.verificationLevel).toBe("METADATA_REVIEWED"); // unchanged: no level given
    expect(after.versions.map((v) => v.version).sort()).toEqual(["1.0.0", "1.1.0"]);
    expect(after.sources).toHaveLength(1); // the same link, not a duplicate
    expect(after.slug).toBe(slug);
    // Approving the update queues validation unless a run is still pending; the worker stamps
    // the version it actually checked, so a pending run covers 1.1.0. Never two at once.
    expect(await db.validationRun.count({ where: { datasetId, status: { in: ["QUEUED", "RUNNING"] } } })).toBeLessThanOrEqual(1);
    expect(await db.validationRun.count({ where: { datasetId } })).toBeGreaterThanOrEqual(1);
  });
});

describe("approve an upload", () => {
  it("hosted files become SLOD distributions with a stored preview", async () => {
    const { id } = (await createSubmission(carol, "DIRECT_UPLOAD")) as { id: string };
    await saveDatasetDraft(carol, id, proposal({ title: `${TAG} Tea exports by month` }));
    await db.submissionFile.create({
      data: {
        submissionId: id,
        originalName: "tea exports.csv",
        storageKey: `datasets/${id}/${crypto.randomUUID()}.csv`,
        byteSize: BigInt(1234),
        detectedMimeType: "text/csv",
        status: "ACCEPTED",
        report: {
          format: "csv",
          columns: [{ name: "month" }, { name: "tonnes" }],
          rowCount: 2,
          sample: [
            ["2024-01", 21000],
            ["2024-02", 19500],
          ],
        },
      },
    });
    await db.submissionFile.create({
      data: {
        submissionId: id,
        originalName: "bad.csv",
        storageKey: `quarantine/${id}/${crypto.randomUUID()}.csv`,
        byteSize: BigInt(1),
        status: "REJECTED",
      },
    });
    expect(await submitSubmission(carol, id)).toEqual({ ok: true });

    const res = await decide(eddie, id, {
      decision: "APPROVE",
      publicNote: "Approved.",
      checklist: allPassed(REVIEW_CHECKLIST),
      verificationLevel: "COMMUNITY_SUBMITTED",
    });
    expect(res.ok).toBe(true);
    const dataset = await db.dataset.findUniqueOrThrow({
      where: { slug: (res as { datasetSlug: string }).datasetSlug },
      include: { distributions: true },
    });
    expect(dataset.hostingProvider).toBe("SLOD");
    expect(dataset.repositoryUrl).toBeNull();
    expect(dataset.samplePreview).toEqual({
      columns: ["month", "tonnes"],
      rows: [
        ["2024-01", 21000],
        ["2024-02", 19500],
      ],
    });
    expect(dataset.distributions).toHaveLength(1);
    const d = dataset.distributions[0]!;
    expect(d).toMatchObject({ hostingProvider: "SLOD", format: "CSV", title: "tea exports.csv" });
    expect(d.storageKey).toMatch(/^datasets\//);
    expect(d.downloadUrl).toMatch(new RegExp(`/api/out/distribution/${d.id}$`));
  });
});

describe("government source suggestions", () => {
  async function suggestion(name: string) {
    const { id } = (await createSubmission(carol, "GOVERNMENT_SOURCE")) as { id: string };
    await saveSuggestionDraft(carol, id, {
      kind: "PUBLICATION",
      institutionName: name,
      institutionWebsite: "https://www.example.gov.lk/",
      institutionType: "GOVERNMENT_DEPARTMENT",
      publicationTitle: `${TAG} Annual Report`,
      publicationUrl: `https://www.example.gov.lk/${Math.random()}.pdf`,
      publicationType: "ANNUAL_REPORT",
    });
    expect(await submitSubmission(carol, id)).toEqual({ ok: true });
    return db.submission.findUniqueOrThrow({ where: { id }, select: { id: true, suggestedSourceId: true, suggestedPublicationId: true } });
  }

  it("approval makes the suggested records public with a readable slug", async () => {
    const s = await suggestion(`${TAG} Census Office`);
    const res = await decide(eddie, s.id, { decision: "APPROVE", publicNote: "Thanks.", checklist: allPassed(SUGGESTION_CHECKLIST) });
    expect(res).toEqual({ ok: true, status: "APPROVED" });
    const source = await db.source.findUniqueOrThrow({ where: { id: s.suggestedSourceId! } });
    expect(source).toMatchObject({ isPublic: true, discoveryStatus: "APPROVED" });
    expect(source.slug).toBe(`${TAG} Census Office`.toLowerCase().replace(/[^a-z0-9]+/g, "-"));
    const pub = await db.publication.findUniqueOrThrow({ where: { id: s.suggestedPublicationId! } });
    expect(pub).toMatchObject({ isPublic: true, discoveryStatus: "APPROVED" });
  });

  it("rejection archives them and keeps them private", async () => {
    const s = await suggestion(`${TAG} Survey Office`);
    expect(await decide(rita, s.id, { decision: "REJECT", publicNote: "Already listed." })).toEqual({ ok: true, status: "REJECTED" });
    expect(await db.source.findUniqueOrThrow({ where: { id: s.suggestedSourceId! } })).toMatchObject({
      isPublic: false,
      discoveryStatus: "ARCHIVED",
    });
    expect(await db.publication.findUniqueOrThrow({ where: { id: s.suggestedPublicationId! } })).toMatchObject({
      isPublic: false,
      discoveryStatus: "ARCHIVED",
    });
  });
});

describe("edge paths", () => {
  const approve = (extra: Record<string, unknown> = {}) => ({
    decision: "APPROVE",
    publicNote: "Approved.",
    checklist: allPassed(REVIEW_CHECKLIST),
    verificationLevel: "COMMUNITY_SUBMITTED",
    ...extra,
  });

  it("two editors approving at once: one wins, the other gets a conflict, one dataset exists", async () => {
    const id = await submittedRepo(dave, { title: `${TAG} Fish catch by port` });
    const [a, b] = await Promise.all([decide(eddie, id, approve()), decide(eddie, id, approve())]);
    const outcomes = [a, b].map((r) => (r.ok ? "ok" : r.errors._form)).sort();
    expect(outcomes).toEqual(["conflict", "ok"]);
    expect(await db.dataset.count({ where: { title: `${TAG} Fish catch by port` } })).toBe(1);
    expect(await db.submissionReview.count({ where: { submissionId: id } })).toBe(1);
  });

  it("no sources (not applicable) and a failed inspection approve with no links and no files", async () => {
    const id = await submittedRepo(dave, { title: `${TAG} Bus routes`, sources: [], originalSourceNotApplicable: true });
    await db.submission.update({ where: { id }, data: { inspectionStatus: "FAILED", inspectionError: "unreachable" } });
    const res = await decide(eddie, id, approve());
    expect(res.ok).toBe(true);
    const d = await db.dataset.findUniqueOrThrow({
      where: { slug: (res as { datasetSlug: string }).datasetSlug },
      include: { sources: true, distributions: true },
    });
    expect(d.sources).toEqual([]);
    expect(d.distributions).toEqual([]);
    expect(d.repositoryExternalId).toBeNull();
    expect(d.repositoryUrl).toMatch(/^https:\/\/zenodo\.org\//);
  });

  it("two references to the same source become one link", async () => {
    const id = await submittedRepo(dave, {
      title: `${TAG} Rail freight`,
      sources: [
        { sourceId: publicSourceId, pageReference: "p. 1" },
        { sourceId: publicSourceId, pageReference: "p. 2" },
      ],
    });
    const res = await decide(eddie, id, approve());
    const d = await db.dataset.findUniqueOrThrow({
      where: { slug: (res as { datasetSlug: string }).datasetSlug },
      include: { sources: true },
    });
    expect(d.sources.map((x) => x.pageReference)).toEqual(["p. 1"]);
  });

  it("an update to a new repository replaces the listed files and keeps the slug", async () => {
    const first = await decide(eddie, await submittedRepo(dave, { title: `${TAG} Port traffic` }), approve());
    const slug = (first as { datasetSlug: string }).datasetSlug;
    const dataset = await db.dataset.findUniqueOrThrow({ where: { slug }, include: { distributions: true } });
    expect(dataset.distributions.map((d) => d.title)).toEqual(["yields.csv"]);

    const { id } = (await createUpdateSubmission(dave, dataset.id)) as { id: string };
    const newUrl = "https://huggingface.co/datasets/example/port-traffic";
    await db.submission.update({
      where: { id },
      data: {
        repositoryUrl: newUrl,
        detectedProvider: "HUGGING_FACE",
        inspectionStatus: "SUCCEEDED",
        inspectedUrl: newUrl,
        retrievedMetadata: { external_id: "example/port-traffic", files: [{ name: "traffic.parquet", size: 99 }] },
      },
    });
    expect(await submitSubmission(dave, id)).toEqual({ ok: true });
    expect(await decide(eddie, id, approve({ verificationLevel: undefined }))).toMatchObject({ ok: true, datasetSlug: slug });

    const after = await db.dataset.findUniqueOrThrow({ where: { id: dataset.id }, include: { distributions: true } });
    expect(after).toMatchObject({ repositoryUrl: newUrl, hostingProvider: "HUGGING_FACE", repositoryExternalId: "example/port-traffic" });
    expect(after.distributions.map((d) => [d.title, d.format])).toEqual([["traffic.parquet", "PARQUET"]]);
  });

  it("a suggestion resubmitted after a request for changes reuses its records", async () => {
    const { id } = (await createSubmission(dave, "GOVERNMENT_SOURCE")) as { id: string };
    const draft = {
      kind: "PUBLICATION",
      institutionName: `${TAG} Fisheries Office`,
      institutionWebsite: "https://www.example.gov.lk/",
      institutionType: "GOVERNMENT_DEPARTMENT",
      publicationTitle: `${TAG} Fisheries Bulletin`,
      publicationUrl: "https://www.example.gov.lk/fish.pdf",
      publicationType: "STATISTICAL_BULLETIN",
    };
    await saveSuggestionDraft(dave, id, draft);
    expect(await submitSubmission(dave, id)).toEqual({ ok: true });
    const before = await db.submission.findUniqueOrThrow({ where: { id } });
    expect(await decide(rita, id, { decision: "REQUEST_CHANGES", publicNote: "Add the year." })).toMatchObject({ ok: true });

    await saveSuggestionDraft(dave, id, { ...draft, publicationYear: 2023 });
    expect(await submitSubmission(dave, id)).toEqual({ ok: true });
    const after = await db.submission.findUniqueOrThrow({ where: { id } });
    expect(after.suggestedSourceId).toBe(before.suggestedSourceId);
    expect(after.suggestedPublicationId).toBe(before.suggestedPublicationId);
    expect(await db.source.count({ where: { name: `${TAG} Fisheries Office` } })).toBe(1);
    expect(await db.publication.count({ where: { title: `${TAG} Fisheries Bulletin` } })).toBe(1);
  });
});

describe("several sources and other platforms", () => {
  const approve = (extra: Record<string, unknown> = {}) => ({
    decision: "APPROVE",
    publicNote: "Approved.",
    checklist: allPassed(REVIEW_CHECKLIST),
    verificationLevel: "COMMUNITY_SUBMITTED",
    ...extra,
  });
  const follow = (id: string) =>
    outbound(new NextRequest(`http://localhost/api/out/link/${id}`), { params: Promise.resolve({ kind: "link", id }) });

  let datasetId: string;

  it("each source given as a name and a link is resolved, and the other platforms are published with the dataset", async () => {
    const id = await submittedRepo(lena, {
      title: `${TAG} Vegetable wholesale prices`,
      sources: [
        { sourceId: publicSourceId, publicationUrl: `https://example.lk/${TAG}/prices.pdf` },
        { name: `${TAG} HARTI`, publicationUrl: `https://harti.example.lk/${TAG}/weekly` },
        { name: `${TAG} Department of Agriculture`, publicationUrl: `https://doa.example.lk/${TAG}/costs` },
      ],
      links: [
        { url: "https://www.kaggle.com/datasets/example/lk-vegetable-prices", label: "Kaggle" },
        { url: "https://huggingface.co/datasets/example/lk-vegetable-prices" },
      ],
    });

    const view = await getReviewSubmission(rita, id);
    expect(view?.resolution.map((r) => [r.index, r.needsSource, r.needsPublicationType])).toEqual([
      [0, false, true],
      [1, true, true],
      [2, true, true],
    ]);

    const res = await decide(
      eddie,
      id,
      approve({
        sources: [
          { index: 0, publicationType: "STATISTICAL_BULLETIN" },
          { index: 1, newSource: { name: `${TAG} HARTI`, institutionType: "RESEARCH_INSTITUTE" }, publicationType: "WEB_PAGE" },
          {
            index: 2,
            newSource: { name: `${TAG} Department of Agriculture`, institutionType: "GOVERNMENT_DEPARTMENT" },
            publicationType: "SURVEY_REPORT",
          },
        ],
      }),
    );
    expect(res).toMatchObject({ ok: true });
    const d = await db.dataset.findUniqueOrThrow({
      where: { slug: (res as { datasetSlug: string }).datasetSlug },
      include: { sources: { include: { publication: true } }, links: { orderBy: { sortOrder: "asc" } } },
    });
    datasetId = d.id;
    // The public record keeps the contributor's order: the first source is named as publisher.
    const shown = await getPublishedDataset(d.slug);
    expect(shown?.sources.map((x) => x.publication?.url)).toEqual([
      `https://example.lk/${TAG}/prices.pdf`,
      `https://harti.example.lk/${TAG}/weekly`,
      `https://doa.example.lk/${TAG}/costs`,
    ]);
    expect(d.links.map((l) => [l.url, l.hostingProvider, l.label])).toEqual([
      ["https://www.kaggle.com/datasets/example/lk-vegetable-prices", "HTTP", "Kaggle"],
      ["https://huggingface.co/datasets/example/lk-vegetable-prices", "HUGGING_FACE", null],
    ]);
    const audit = await db.auditLog.findFirstOrThrow({ where: { entityId: d.id, action: "dataset.publish" } });
    expect(audit.after).toMatchObject({ links: 2 });

    // The public record and the outbound link counter both see them.
    expect((await getPublishedDataset(d.slug))?.links).toHaveLength(2);
    const out = await follow(d.links[0]!.id);
    expect(out.status).toBe(302);
    expect(out.headers.get("location")).toBe("https://www.kaggle.com/datasets/example/lk-vegetable-prices");
  });

  it("an update starts from the live links, and its approval replaces them", async () => {
    const { id } = (await createUpdateSubmission(lena, datasetId)) as { id: string };
    const draft = (await getOwnSubmission(lena, id))?.proposedMetadata as { links?: { url: string }[] };
    expect(draft.links?.map((l) => l.url)).toEqual([
      "https://www.kaggle.com/datasets/example/lk-vegetable-prices",
      "https://huggingface.co/datasets/example/lk-vegetable-prices",
    ]);
    const current = draft as Record<string, unknown>;
    expect(
      await saveDatasetDraft(lena, id, { ...current, links: [{ url: "https://zenodo.org/records/4242", label: "Archive copy" }] }),
    ).toEqual({ ok: true });
    expect(await submitSubmission(lena, id)).toEqual({ ok: true });
    expect(await decide(eddie, id, approve({ verificationLevel: undefined }))).toMatchObject({ ok: true });
    const links = await db.datasetLink.findMany({ where: { datasetId } });
    expect(links.map((l) => [l.url, l.hostingProvider, l.label])).toEqual([["https://zenodo.org/records/4242", "ZENODO", "Archive copy"]]);
  });

  it("a link is not followed once its dataset is archived", async () => {
    const link = await db.datasetLink.findFirstOrThrow({ where: { datasetId } });
    await db.dataset.update({ where: { id: datasetId }, data: { publicationStatus: "ARCHIVED", archivedAt: new Date() } });
    expect((await follow(link.id)).status).toBe(404);
  });

  it("refuses an extra link that repeats the dataset's main link", async () => {
    const { id } = (await createSubmission(lena, "EXTERNAL_REPOSITORY")) as { id: string };
    expect(
      await saveDatasetDraft(lena, id, proposal({ title: `${TAG} Repeated link`, links: [{ url: "https://zenodo.org/records/777" }] })),
    ).toEqual({ ok: true });
    await db.submission.update({ where: { id }, data: { repositoryUrl: "https://zenodo.org/records/777/" } });
    expect(await submitSubmission(lena, id)).toEqual({ ok: false, errors: { "links.0.url": "duplicateLink" } });
  });
});
