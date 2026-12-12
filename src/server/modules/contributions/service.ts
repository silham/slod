import "server-only";
import { discardImage } from "@/server/modules/images/cleanup";
import { randomBytes } from "node:crypto";
import { Prisma } from "@/generated/prisma/client";
import type { SubmissionStatus, SubmissionType } from "@/generated/prisma/enums";
import { guessProvider, sameLink } from "@/lib/hosting";
import { can, type Actor } from "@/server/authz/policy";
import { db, type Tx } from "@/server/db";
import { recordAudit } from "@/server/lib/audit";
import { enqueueJob } from "@/server/lib/jobs";
import { checkPublicUrl } from "@/server/lib/url-guard";
import { parseDataDictionary } from "@/server/modules/catalogue/json-fields";
import { publicSourceWhere, publishedDatasetWhere } from "@/server/modules/catalogue/published";
import {
  datasetDraftSchema,
  datasetSubmitSchema,
  fieldErrors,
  suggestionDraftSchema,
  suggestionSubmitSchema,
  type DatasetDraft,
  type FieldErrors,
  type SuggestionProposal,
} from "./schemas";
import { canContributorTransition, isDeletable, isEditable } from "./state";

/**
 * Contribution service (data access layer for submissions).
 *
 * Every function takes the actor explicitly and re-checks permission and
 * ownership itself: server actions are thin wrappers and are never trusted to
 * have checked anything. Another user's submission is indistinguishable from
 * a missing one (null / "notFound").
 */

export type Result<T = object> = ({ ok: true } & T) | { ok: false; errors: FieldErrors };
export const fail = (code: string, field = "_form"): { ok: false; errors: FieldErrors } => ({ ok: false, errors: { [field]: code } });

type SignedIn = NonNullable<Actor>;

export const LIMITS = {
  submissionsCreatedPerDay: 20,
  submissionsSubmittedPerDay: 10,
  inspectionsPerHour: 30,
} as const;

const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;

// ── Reads ────────────────────────────────────────────────────────────────────

const submissionView = {
  id: true,
  kind: true,
  type: true,
  status: true,
  datasetId: true,
  imageKey: true,
  proposedMetadata: true,
  retrievedMetadata: true,
  repositoryUrl: true,
  detectedProvider: true,
  inspectionStatus: true,
  inspectionError: true,
  inspectedAt: true,
  decisionNote: true,
  submittedAt: true,
  decidedAt: true,
  createdAt: true,
  updatedAt: true,
  dataset: { select: { id: true, slug: true, title: true, imageKey: true, category: { select: { imageKey: true } } } },
  files: {
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      originalName: true,
      byteSize: true,
      status: true,
      rejectionReason: true,
      detectedMimeType: true,
      report: true,
    },
  },
} as const satisfies Prisma.SubmissionSelect;

export type OwnSubmission = Prisma.SubmissionGetPayload<{ select: typeof submissionView }>;

export async function getOwnSubmission(actor: Actor, id: string): Promise<OwnSubmission | null> {
  if (!actor || !isUuid(id)) return null;
  const row = await db.submission.findFirst({ where: { id, submitterId: actor.userId }, select: submissionView });
  if (!row || !can(actor, "submission.read_own", { ownerId: actor.userId })) return null;
  return row;
}

export async function listOwnSubmissions(actor: Actor) {
  if (!actor || !can(actor, "submission.read_own", { ownerId: actor.userId })) return [];
  return db.submission.findMany({
    where: { submitterId: actor.userId },
    orderBy: { updatedAt: "desc" },
    select: {
      id: true,
      kind: true,
      type: true,
      status: true,
      proposedMetadata: true,
      submittedAt: true,
      updatedAt: true,
      dataset: { select: { slug: true, title: true } },
    },
  });
}

export type WorkspaceCounts = { published: number; inReview: number; needsChanges: number; drafts: number };

/** Counts for the contributor workspace summary. Scoped to the actor's own records. */
export async function getOwnWorkspaceCounts(actor: Actor): Promise<WorkspaceCounts> {
  const empty = { published: 0, inReview: 0, needsChanges: 0, drafts: 0 };
  if (!actor || !can(actor, "submission.read_own", { ownerId: actor.userId })) return empty;
  const [groups, published] = await Promise.all([
    db.submission.groupBy({ by: ["status"], where: { submitterId: actor.userId }, _count: { _all: true } }),
    db.dataset.count({ where: { ...publishedDatasetWhere, contributor: { userId: actor.userId } } }),
  ]);
  const n = (...statuses: string[]) => groups.filter((g) => statuses.includes(g.status)).reduce((sum, g) => sum + g._count._all, 0);
  return { published, inReview: n("SUBMITTED", "UNDER_REVIEW"), needsChanges: n("NEEDS_CHANGES"), drafts: n("DRAFT") };
}

/** Audit actions shown to the submitter, mapped to Dashboard.submission.events keys. */
const TIMELINE_EVENTS = {
  "submission.submit": "submit",
  "submission.start_review": "start_review",
  "submission.request_changes": "request_changes",
  "submission.approve": "approve",
  "submission.reject": "reject",
} as const;
export type TimelineEvent = { event: "create" | (typeof TIMELINE_EVENTS)[keyof typeof TIMELINE_EVENTS]; at: Date };

/**
 * The submitter's view of a submission's history, from audit rows. Shows what
 * happened and when, never who on the staff side did it.
 */
export async function getSubmissionTimeline(actor: Actor, id: string): Promise<TimelineEvent[]> {
  const s = await getOwnSubmission(actor, id);
  if (!s) return [];
  const rows = await db.auditLog.findMany({
    where: { entityType: "submission", entityId: s.id, action: { in: Object.keys(TIMELINE_EVENTS) } },
    orderBy: { createdAt: "asc" },
    select: { action: true, createdAt: true },
  });
  return [
    { event: "create", at: s.createdAt },
    ...rows.map((r) => ({ event: TIMELINE_EVENTS[r.action as keyof typeof TIMELINE_EVENTS], at: r.createdAt })),
  ];
}

/** Published datasets the actor contributed, with any update the actor already has open. */
export async function listOwnPublishedDatasets(actor: Actor) {
  if (!actor || !can(actor, "dashboard.view")) return [];
  return db.dataset.findMany({
    where: { ...publishedDatasetWhere, contributor: { userId: actor.userId } },
    orderBy: { title: "asc" },
    select: {
      id: true,
      slug: true,
      title: true,
      updatedAt: true,
      submissions: {
        where: { kind: "UPDATE", submitterId: actor.userId, status: { in: ["DRAFT", "SUBMITTED", "UNDER_REVIEW", "NEEDS_CHANGES"] } },
        select: { id: true, status: true },
        take: 1,
      },
    },
  });
}

/** Display title for a submission of any type, from its proposal. */
export function submissionTitle(s: { type: SubmissionType; proposedMetadata: unknown }): string | null {
  const p = (s.proposedMetadata ?? {}) as Record<string, unknown>;
  const candidate = s.type === "GOVERNMENT_SOURCE" ? (p.publicationTitle ?? p.institutionName) : p.title;
  return typeof candidate === "string" && candidate.trim() ? candidate.trim() : null;
}

// ── Create ───────────────────────────────────────────────────────────────────

export async function createSubmission(actor: Actor, type: SubmissionType): Promise<Result<{ id: string }>> {
  if (!actor || !can(actor, "submission.create")) return fail("forbidden");
  const recent = await db.submission.count({
    where: { submitterId: actor.userId, createdAt: { gte: new Date(Date.now() - DAY_MS) } },
  });
  if (recent >= LIMITS.submissionsCreatedPerDay) return fail("rateLimited");
  const created = await db.submission.create({
    data: { type, kind: "NEW", submitterId: actor.userId, proposedMetadata: {} },
    select: { id: true },
  });
  return { ok: true, id: created.id };
}

/**
 * Propose changes to a published dataset the actor contributed. The live record
 * is untouched until a reviewer approves the UPDATE submission (M3).
 * Re-uses an open update submission for the same dataset instead of creating another.
 */
export async function createUpdateSubmission(actor: Actor, datasetId: string): Promise<Result<{ id: string; reused: boolean }>> {
  if (!actor || !can(actor, "submission.create") || !isUuid(datasetId)) return fail("forbidden");
  const dataset = await db.dataset.findFirst({
    where: { ...publishedDatasetWhere, id: datasetId, contributor: { userId: actor.userId } },
    include: {
      sources: { where: { source: publicSourceWhere }, orderBy: [{ role: "asc" }, { createdAt: "asc" }], include: { publication: true } },
      links: { orderBy: { sortOrder: "asc" } },
    },
  });
  if (!dataset) return fail("notFound");
  const open = await db.submission.findFirst({
    where: {
      kind: "UPDATE",
      datasetId,
      submitterId: actor.userId,
      status: { in: ["DRAFT", "SUBMITTED", "UNDER_REVIEW", "NEEDS_CHANGES"] },
    },
    select: { id: true },
  });
  if (open) return { ok: true, id: open.id, reused: true };

  const recent = await db.submission.count({
    where: { submitterId: actor.userId, createdAt: { gte: new Date(Date.now() - DAY_MS) } },
  });
  if (recent >= LIMITS.submissionsCreatedPerDay) return fail("rateLimited");

  const proposal = datasetAsDraft(dataset);

  const created = await db.submission.create({
    data: {
      // Uploaded datasets take new files through an update; hosted ones a new link.
      type: dataset.hostingProvider === "SLOD" ? "DIRECT_UPLOAD" : "EXTERNAL_REPOSITORY",
      kind: "UPDATE",
      datasetId,
      submitterId: actor.userId,
      repositoryUrl: dataset.repositoryUrl,
      detectedProvider: dataset.hostingProvider,
      proposedMetadata: toJson(proposal),
    },
    select: { id: true },
  });
  return { ok: true, id: created.id, reused: false };
}

/** A published dataset as a draft proposal: the starting point of an update, and the "before" side of its diff. */
export type DatasetWithSources = Prisma.DatasetGetPayload<{
  include: { sources: { include: { publication: true } }; links: true };
}>;

export function datasetAsDraft(dataset: DatasetWithSources): DatasetDraft {
  const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : undefined);
  const draft: DatasetDraft = {
    title: dataset.title,
    summary: dataset.summary,
    description: dataset.description,
    useCases: dataset.useCases ?? undefined,
    language: (["en", "si", "ta", "mul"].includes(dataset.language) ? dataset.language : "en") as DatasetDraft["language"],
    categoryId: dataset.categoryId,
    subcategoryId: dataset.subcategoryId ?? undefined,
    keywords: dataset.keywords,
    licenseId: (dataset.licenseId ?? undefined) as DatasetDraft["licenseId"],
    licenseName: dataset.licenseName ?? undefined,
    licenseUrl: dataset.licenseUrl ?? undefined,
    attributionText: dataset.attributionText ?? undefined,
    redistributionNotes: dataset.redistributionNotes ?? undefined,
    sources: dataset.sources.slice(0, 10).map((s) => ({
      sourceId: s.sourceId,
      publicationTitle: s.publication?.isPublic ? s.publication.title : undefined,
      publicationUrl: s.publication?.isPublic ? s.publication.url : undefined,
      pageReference: s.pageReference ?? undefined,
      tableReference: s.tableReference ?? undefined,
    })),
    links: dataset.links.slice(0, 10).map((l) => ({ url: l.url, label: l.label ?? undefined })),
    issuedDate: day(dataset.issuedDate),
    temporalStart: day(dataset.temporalStart),
    temporalEnd: day(dataset.temporalEnd),
    temporalCoverageNote: dataset.temporalCoverageNote ?? undefined,
    geographicCoverage: dataset.geographicCoverage ?? undefined,
    spatialGranularity: dataset.spatialGranularity ?? undefined,
    extractionMethod: dataset.extractionMethod ?? undefined,
    transformationProcess: dataset.transformationProcess ?? undefined,
    cleaningProcedures: dataset.cleaningProcedures ?? undefined,
    assumptions: dataset.assumptions ?? undefined,
    limitations: dataset.limitations ?? undefined,
    knownIssues: dataset.knownIssues ?? undefined,
    dataDictionary: parseDataDictionary(dataset.dataDictionary),
  };
  // Stored values may predate today's rules; keep only what still validates.
  const parsed = datasetDraftSchema.safeParse(draft);
  return parsed.success ? parsed.data : stripInvalid(draft);
}

// ── Drafts ───────────────────────────────────────────────────────────────────

/** The actor's own submission, or null. Callers still check `isEditable` for the action at hand. */
export async function editableOwn(actor: Actor, id: string) {
  if (!actor || !isUuid(id)) return null;
  const s = await db.submission.findFirst({
    where: { id, submitterId: actor.userId },
    select: { id: true, type: true, kind: true, status: true, submittedAt: true, repositoryUrl: true, inspectionStatus: true },
  });
  if (!s || !can(actor, "submission.edit_own", { ownerId: actor.userId })) return null;
  return s;
}

export async function saveDatasetDraft(actor: Actor, id: string, input: unknown): Promise<Result> {
  const s = await editableOwn(actor, id);
  if (!s) return fail("notFound");
  if (!isEditable(s.status)) return fail("notEditable");
  if (s.type === "GOVERNMENT_SOURCE") return fail("wrongType");
  const parsed = datasetDraftSchema.safeParse(input);
  if (!parsed.success) return { ok: false, errors: fieldErrors(parsed.error) };
  await db.submission.update({ where: { id: s.id }, data: { proposedMetadata: toJson(parsed.data) } });
  return { ok: true };
}

export async function saveSuggestionDraft(actor: Actor, id: string, input: unknown): Promise<Result> {
  const s = await editableOwn(actor, id);
  if (!s) return fail("notFound");
  if (!isEditable(s.status)) return fail("notEditable");
  if (s.type !== "GOVERNMENT_SOURCE") return fail("wrongType");
  const parsed = suggestionDraftSchema.safeParse(input);
  if (!parsed.success) return { ok: false, errors: fieldErrors(parsed.error) };
  await db.submission.update({ where: { id: s.id }, data: { proposedMetadata: toJson(parsed.data) } });
  return { ok: true };
}

type Resolver = (hostname: string) => Promise<string[]>;

/**
 * Set the repository URL and queue a metadata inspection. The web app only
 * pre-checks the URL; the worker's safe_fetch re-checks every hop.
 */
export async function setRepositoryUrl(actor: Actor, id: string, rawUrl: unknown, options: { resolver?: Resolver } = {}): Promise<Result> {
  const s = await editableOwn(actor, id);
  if (!s || !actor) return fail("notFound");
  if (!isEditable(s.status)) return fail("notEditable");
  if (s.type !== "EXTERNAL_REPOSITORY") return fail("wrongType");
  if (typeof rawUrl !== "string" || !rawUrl.trim()) return fail("required", "repositoryUrl");

  const check = await checkPublicUrl(rawUrl.trim(), options.resolver);
  if (!check.ok) return fail(check.reason, "repositoryUrl");
  const url = check.url.toString();

  // Same URL, already inspected or in progress: nothing to do.
  if (url === s.repositoryUrl && (s.inspectionStatus === "PENDING" || s.inspectionStatus === "SUCCEEDED")) return { ok: true };

  const recentInspections = await db.job.count({
    where: {
      type: "repo.inspect",
      createdAt: { gte: new Date(Date.now() - HOUR_MS) },
      payload: { path: ["userId"], equals: actor.userId },
    },
  });
  if (recentInspections >= LIMITS.inspectionsPerHour) return fail("rateLimited", "repositoryUrl");

  await db.$transaction(async (tx) => {
    await tx.submission.update({
      where: { id: s.id },
      data: {
        repositoryUrl: url,
        inspectedUrl: url,
        inspectionStatus: "PENDING",
        inspectionError: null,
        inspectedAt: null,
        retrievedMetadata: Prisma.DbNull,
        detectedProvider: guessProvider(check.url),
      },
    });
    await enqueueJob(tx, "repo.inspect", { submissionId: s.id, url, userId: actor.userId }, { maxAttempts: 4 });
  });
  return { ok: true };
}

export async function deleteDraft(actor: Actor, id: string): Promise<Result> {
  const s = await editableOwn(actor, id);
  if (!s || !actor) return fail("notFound");
  if (!isDeletable(s.status, s.submittedAt)) return fail("notDeletable");
  const { imageKey } = await db.submission.findUniqueOrThrow({ where: { id: s.id }, select: { imageKey: true } });
  await db.$transaction(async (tx) => {
    await tx.submission.delete({ where: { id: s.id } });
    await recordAudit(tx, { actorId: actor.userId, action: "submission.delete_draft", entityType: "submission", entityId: s.id });
  });
  await discardImage(imageKey);
  return { ok: true };
}

// ── Submit ───────────────────────────────────────────────────────────────────

export async function submitSubmission(actor: Actor, id: string): Promise<Result> {
  if (!actor) return fail("notFound");
  const s = await db.submission.findFirst({
    where: { id: isUuid(id) ? id : undefined, submitterId: actor.userId },
    select: {
      id: true,
      type: true,
      kind: true,
      status: true,
      repositoryUrl: true,
      proposedMetadata: true,
      suggestedSourceId: true,
      suggestedPublicationId: true,
      files: { select: { status: true } },
    },
  });
  if (!s || !isUuid(id) || !can(actor, "submission.edit_own", { ownerId: actor.userId })) return fail("notFound");
  if (!canContributorTransition(s.status, "SUBMITTED")) return fail("notEditable");

  const recentSubmits = await db.auditLog.count({
    where: { actorId: actor.userId, action: "submission.submit", createdAt: { gte: new Date(Date.now() - DAY_MS) } },
  });
  if (recentSubmits >= LIMITS.submissionsSubmittedPerDay) return fail("rateLimited");

  if (s.type === "GOVERNMENT_SOURCE") return submitSuggestion(actor, s, s.proposedMetadata);

  const errors: FieldErrors = {};
  // An update may change metadata only: it needs no new link or file, but never
  // goes to review with a file still being checked.
  const isNew = s.kind === "NEW";
  if (isNew && s.type === "EXTERNAL_REPOSITORY" && !s.repositoryUrl) errors.repositoryUrl = "repositoryRequired";
  if (s.type === "DIRECT_UPLOAD") {
    if (s.files.some((f) => ["PENDING_UPLOAD", "QUARANTINED", "VALIDATING"].includes(f.status))) errors.files = "filesStillProcessing";
    else if (isNew && !s.files.some((f) => f.status === "ACCEPTED")) errors.files = "needsAcceptedFile";
  }
  // The data checks above are reported together with the field errors, so the form can open the first step that needs work.
  const parsed = datasetSubmitSchema.safeParse(s.proposedMetadata);
  if (!parsed.success) return { ok: false, errors: { ...errors, ...fieldErrors(parsed.error) } };
  const proposal = parsed.data;
  const category = await db.category.findFirst({
    where: { id: proposal.categoryId, isActive: true, parentId: null },
    select: { id: true, children: { where: { isActive: true }, select: { id: true } } },
  });
  if (!category) errors.categoryId = "invalid";
  else if (proposal.subcategoryId && !category.children.some((c) => c.id === proposal.subcategoryId)) {
    errors.subcategoryId = "invalid";
  }
  for (const [index, ref] of proposal.sources.entries()) {
    if (!ref.sourceId) continue;
    const found = await db.source.count({ where: { ...publicSourceWhere, id: ref.sourceId } });
    if (!found) errors[`sources.${index}.sourceId`] = "invalid";
  }
  // The main repository is already the dataset's primary link.
  proposal.links.forEach((link, index) => {
    if (s.repositoryUrl && sameLink(link.url, s.repositoryUrl)) errors[`links.${index}.url`] ??= "duplicateLink";
  });
  if (Object.keys(errors).length) return { ok: false, errors };

  await db.$transaction(async (tx) => {
    await markSubmitted(tx, actor.userId, s.id, s.status, toJson(proposal));
  });
  return { ok: true };
}

async function submitSuggestion(
  actor: SignedIn,
  s: { id: string; status: SubmissionStatus; suggestedSourceId: string | null; suggestedPublicationId: string | null },
  raw: unknown,
): Promise<Result> {
  const { id, status: from } = s;
  const parsed = suggestionSubmitSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, errors: fieldErrors(parsed.error) };
  const p: SuggestionProposal = parsed.data;
  if (p.existingSourceId) {
    const exists = await db.source.count({ where: { ...publicSourceWhere, id: p.existingSourceId } });
    if (!exists) return fail("invalid", "existingSourceId");
  }

  await db.$transaction(async (tx) => {
    // Suggestions become private DISCOVERED records for the source-review
    // workflow. Nothing becomes public until a reviewer approves it. A
    // resubmission (after a request for changes) updates the records it
    // created the first time instead of adding new ones.
    let sourceId = p.existingSourceId ?? null;
    let ownSourceId: string | null = null;
    if (!sourceId) {
      const data = {
        name: p.institutionName!,
        acronym: p.institutionAcronym ?? null,
        website: p.institutionWebsite ?? null,
        institutionType: p.institutionType!,
      };
      const reusable = s.suggestedSourceId
        ? await tx.source.findFirst({ where: { id: s.suggestedSourceId, isPublic: false }, select: { id: true } })
        : null;
      const source = reusable
        ? await tx.source.update({ where: { id: reusable.id }, data, select: { id: true } })
        : await tx.source.create({
            data: { ...data, slug: await uniqueSourceSlug(tx, p.institutionName!), discoveryStatus: "DISCOVERED", isPublic: false },
            select: { id: true },
          });
      sourceId = ownSourceId = source.id;
    }
    let publicationId: string | null = null;
    if (p.kind !== "INSTITUTION") {
      const data = {
        sourceId,
        title: p.publicationTitle!,
        url: p.publicationUrl!,
        publicationType: p.publicationType!,
        publicationYear: p.publicationYear ?? null,
        notes: p.notes ?? null,
      };
      const reusable = s.suggestedPublicationId
        ? await tx.publication.findFirst({ where: { id: s.suggestedPublicationId, isPublic: false }, select: { id: true } })
        : null;
      const publication = reusable
        ? await tx.publication.update({ where: { id: reusable.id }, data, select: { id: true } })
        : await tx.publication.create({ data: { ...data, discoveryStatus: "DISCOVERED", isPublic: false }, select: { id: true } });
      publicationId = publication.id;
    } else if (s.suggestedPublicationId) {
      await tx.publication.deleteMany({ where: { id: s.suggestedPublicationId, isPublic: false, datasets: { none: {} } } });
    }
    if (s.suggestedSourceId && s.suggestedSourceId !== ownSourceId) {
      // Switched to an existing source: drop the private record made earlier, once nothing uses it.
      await tx.source.deleteMany({
        where: { id: s.suggestedSourceId, isPublic: false, datasets: { none: {} }, publications: { none: {} } },
      });
    }
    await tx.submission.update({
      where: { id },
      data: { suggestedSourceId: ownSourceId, suggestedPublicationId: publicationId },
    });
    await markSubmitted(tx, actor.userId, id, from, toJson(p));
  });
  return { ok: true };
}

async function markSubmitted(tx: Tx, actorId: string, id: string, from: SubmissionStatus, proposal: Prisma.InputJsonValue) {
  // Conditional on the status we validated, so a concurrent submit cannot double-apply.
  const updated = await tx.submission.updateMany({
    where: { id, status: from },
    data: { status: "SUBMITTED", submittedAt: new Date(), proposedMetadata: proposal },
  });
  if (updated.count !== 1) throw new Error("Submission changed while submitting");
  await recordAudit(tx, {
    actorId,
    action: "submission.submit",
    entityType: "submission",
    entityId: id,
    before: { status: from },
    after: { status: "SUBMITTED" },
  });
}

// ── Helpers ──────────────────────────────────────────────────────────────────

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID.test(value);
}

function toJson(value: unknown): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(value ?? {})) as Prisma.InputJsonValue;
}

function stripInvalid(draft: DatasetDraft): DatasetDraft {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(draft)) {
    const one = datasetDraftSchema.safeParse({ [key]: value });
    if (one.success) Object.assign(out, one.data);
  }
  return out as DatasetDraft;
}

async function uniqueSourceSlug(tx: Tx, name: string): Promise<string> {
  const base =
    name
      .normalize("NFKD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) || "source";
  for (let i = 0; i < 5; i++) {
    const slug = `${base}-${randomBytes(3).toString("hex")}`;
    if (!(await tx.source.findUnique({ where: { slug }, select: { id: true } }))) return slug;
  }
  throw new Error("Could not allocate a source slug");
}
