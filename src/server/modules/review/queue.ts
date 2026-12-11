import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import type { SubmissionKind, SubmissionStatus, SubmissionType } from "@/generated/prisma/enums";
import { can, type Actor } from "@/server/authz/policy";
import { db } from "@/server/db";
import { datasetDraftSchema, suggestionDraftSchema, type DatasetDraft, type SuggestionDraft } from "@/server/modules/contributions/schemas";
import { datasetAsDraft, isUuid, submissionTitle } from "@/server/modules/contributions/service";
import { resolutionNeeds, type ResolutionNeed } from "./approve";
import { REVIEWABLE } from "./decide";

/**
 * Staff reads for the review workflow. Drafts are never shown: they are the
 * contributor's unfinished work. Internal notes are returned only here, to
 * reviewers; the contributor's queries in the contributions module never
 * select them.
 */

export const QUEUE_FILTERS = ["open", "needs_changes", "approved", "rejected", "all"] as const;
export type QueueFilter = (typeof QUEUE_FILTERS)[number];

const FILTER_STATUSES: Record<QueueFilter, SubmissionStatus[]> = {
  open: REVIEWABLE,
  needs_changes: ["NEEDS_CHANGES"],
  approved: ["APPROVED"],
  rejected: ["REJECTED"],
  all: ["SUBMITTED", "UNDER_REVIEW", "NEEDS_CHANGES", "APPROVED", "REJECTED", "ARCHIVED"],
};

export const QUEUE_PAGE_SIZE = 25;

export type QueueItem = {
  id: string;
  kind: SubmissionKind;
  type: SubmissionType;
  status: SubmissionStatus;
  title: string | null;
  submitter: { name: string; username: string | null };
  mine: boolean;
  submittedAt: Date | null;
  updatedAt: Date;
  datasetSlug: string | null;
};

export async function listReviewQueue(
  actor: Actor,
  options: { filter?: QueueFilter; type?: SubmissionType; page?: number } = {},
): Promise<{ items: QueueItem[]; total: number; page: number; pageCount: number }> {
  if (!actor || !can(actor, "submission.review")) return { items: [], total: 0, page: 1, pageCount: 0 };
  const filter = options.filter ?? "open";
  const where: Prisma.SubmissionWhereInput = {
    status: { in: FILTER_STATUSES[filter] },
    ...(options.type ? { type: options.type } : {}),
  };
  const total = await db.submission.count({ where });
  const pageCount = Math.ceil(total / QUEUE_PAGE_SIZE);
  const page = Math.min(Math.max(1, options.page ?? 1), Math.max(1, pageCount));
  const rows = await db.submission.findMany({
    where,
    // Open items oldest first (first come, first reviewed); history newest first.
    orderBy: filter === "open" ? [{ submittedAt: "asc" }, { id: "asc" }] : [{ updatedAt: "desc" }, { id: "asc" }],
    skip: (page - 1) * QUEUE_PAGE_SIZE,
    take: QUEUE_PAGE_SIZE,
    select: {
      id: true,
      kind: true,
      type: true,
      status: true,
      proposedMetadata: true,
      submittedAt: true,
      updatedAt: true,
      submitterId: true,
      submitter: { select: { name: true, profile: { select: { username: true } } } },
      dataset: { select: { slug: true } },
    },
  });
  return {
    total,
    page,
    pageCount,
    items: rows.map((r) => ({
      id: r.id,
      kind: r.kind,
      type: r.type,
      status: r.status,
      title: submissionTitle(r),
      submitter: { name: r.submitter.name, username: r.submitter.profile?.username ?? null },
      mine: r.submitterId === actor.userId,
      submittedAt: r.submittedAt,
      updatedAt: r.updatedAt,
      datasetSlug: r.dataset?.slug ?? null,
    })),
  };
}

/** Open review counts for the admin overview and navigation badge. */
export async function countOpenReviews(actor: Actor): Promise<number> {
  if (!actor || !can(actor, "submission.review")) return 0;
  return db.submission.count({ where: { status: { in: REVIEWABLE } } });
}

const reviewSelect = {
  imageKey: true,
  id: true,
  kind: true,
  type: true,
  status: true,
  submitterId: true,
  datasetId: true,
  proposedMetadata: true,
  retrievedMetadata: true,
  repositoryUrl: true,
  detectedProvider: true,
  inspectionStatus: true,
  inspectionError: true,
  inspectedUrl: true,
  inspectedAt: true,
  decisionNote: true,
  submittedAt: true,
  decidedAt: true,
  createdAt: true,
  suggestedSource: {
    select: {
      id: true,
      slug: true,
      name: true,
      acronym: true,
      website: true,
      institutionType: true,
      isPublic: true,
      discoveryStatus: true,
    },
  },
  suggestedPublication: {
    select: { id: true, title: true, url: true, publicationType: true, publicationYear: true, isPublic: true, discoveryStatus: true },
  },
  submitter: {
    select: {
      id: true,
      name: true,
      createdAt: true,
      profile: { select: { username: true, displayName: true, affiliationText: true, affiliationVerifiedAt: true, isPublic: true } },
    },
  },
  dataset: { select: { id: true, slug: true, title: true, publicationStatus: true, verificationLevel: true, version: true } },
  files: {
    orderBy: { createdAt: "asc" },
    select: { id: true, originalName: true, byteSize: true, status: true, rejectionReason: true, detectedMimeType: true, report: true },
  },
  reviews: {
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      decision: true,
      checklist: true,
      publicNote: true,
      internalNote: true,
      verificationLevel: true,
      createdAt: true,
      reviewer: { select: { name: true } },
    },
  },
} as const satisfies Prisma.SubmissionSelect;

export type ReviewSubmission = Prisma.SubmissionGetPayload<{ select: typeof reviewSelect }>;

export type ReviewView = {
  submission: ReviewSubmission;
  title: string | null;
  mine: boolean;
  reviewable: boolean;
  /** Dataset submissions: the proposal as submitted (draft-parsed so a stale proposal still displays). */
  proposal: DatasetDraft | null;
  suggestion: SuggestionDraft | null;
  /** UPDATE submissions: the live record in proposal shape, for the diff. */
  current: DatasetDraft | null;
  /** Names for every source id and category id the proposal or the live record mentions. */
  sourceNames: Record<string, string>;
  categoryNames: Record<string, string>;
  resolution: ResolutionNeed[];
  /** Possible duplicates, for the checklist's "duplicates" item. */
  similarDatasets: { slug: string; title: string; publicationStatus: string }[];
  similarSources: { slug: string; name: string; acronym: string | null; isPublic: boolean }[];
  history: { action: string; at: Date; actor: string | null }[];
};

export async function getReviewSubmission(actor: Actor, id: string): Promise<ReviewView | null> {
  if (!actor || !can(actor, "submission.review") || !isUuid(id)) return null;
  const s = await db.submission.findUnique({ where: { id }, select: reviewSelect });
  if (!s || s.status === "DRAFT") return null;

  const isSuggestion = s.type === "GOVERNMENT_SOURCE";
  const proposalParse = isSuggestion ? null : datasetDraftSchema.safeParse(s.proposedMetadata);
  const proposal = proposalParse?.success ? proposalParse.data : null;
  const suggestionParse = isSuggestion ? suggestionDraftSchema.safeParse(s.proposedMetadata) : null;
  const suggestion = suggestionParse?.success ? suggestionParse.data : null;

  let current: DatasetDraft | null = null;
  if (s.kind === "UPDATE" && s.datasetId) {
    const dataset = await db.dataset.findUnique({
      where: { id: s.datasetId },
      include: {
        sources: {
          where: { source: { isPublic: true } },
          orderBy: [{ role: "asc" }, { createdAt: "asc" }],
          include: { publication: true },
        },
        links: { orderBy: { sortOrder: "asc" } },
      },
    });
    if (dataset) current = datasetAsDraft(dataset);
  }

  const sourceIds = new Set<string>();
  for (const ref of [...(proposal?.sources ?? []), ...(current?.sources ?? [])]) if (ref.sourceId) sourceIds.add(ref.sourceId);
  if (suggestion?.existingSourceId) sourceIds.add(suggestion.existingSourceId);
  const categoryIds = [proposal?.categoryId, proposal?.subcategoryId, current?.categoryId, current?.subcategoryId].filter(
    (x): x is string => typeof x === "string" && isUuid(x),
  );

  const [sources, categories, resolution, history] = await Promise.all([
    sourceIds.size ? db.source.findMany({ where: { id: { in: [...sourceIds] } }, select: { id: true, name: true } }) : [],
    categoryIds.length ? db.category.findMany({ where: { id: { in: categoryIds } }, select: { id: true, name: true } }) : [],
    proposal?.sources && s.status !== "APPROVED" ? db.$transaction((tx) => resolutionNeeds(tx, proposal.sources ?? [])) : [],
    db.auditLog.findMany({
      where: { entityType: "submission", entityId: s.id },
      orderBy: { createdAt: "asc" },
      select: { action: true, createdAt: true, actor: { select: { name: true } } },
    }),
  ]);

  const title = submissionTitle(s);
  const similarDatasets = await findSimilarDatasets(proposal?.title, s.repositoryUrl, s.datasetId);
  const similarSources = await findSimilarSources(
    suggestion?.institutionName ?? null,
    suggestion?.institutionAcronym ?? null,
    s.suggestedSource?.id ?? null,
  );

  return {
    submission: s,
    title,
    mine: s.submitterId === actor.userId,
    reviewable: REVIEWABLE.includes(s.status),
    proposal,
    suggestion,
    current,
    sourceNames: Object.fromEntries(sources.map((x) => [x.id, x.name])),
    categoryNames: Object.fromEntries(categories.map((x) => [x.id, x.name])),
    resolution,
    similarDatasets,
    similarSources,
    history: history.map((h) => ({ action: h.action, at: h.createdAt, actor: h.actor?.name ?? null })),
  };
}

async function findSimilarDatasets(title: string | undefined, repositoryUrl: string | null, exceptId: string | null) {
  if (!title && !repositoryUrl) return [];
  const rows = await db.$queryRaw<{ slug: string; title: string; publication_status: string }[]>`
    SELECT d.slug, d.title, d.publication_status::text AS publication_status
    FROM datasets d
    WHERE (d.id IS DISTINCT FROM ${exceptId}::uuid)
      AND (
        (${title ?? null}::text IS NOT NULL AND similarity(d.title, ${title ?? ""}) > 0.35)
        OR (${repositoryUrl}::text IS NOT NULL AND d.repository_url = ${repositoryUrl})
      )
    ORDER BY similarity(d.title, ${title ?? ""}) DESC
    LIMIT 5`;
  return rows.map((r) => ({ slug: r.slug, title: r.title, publicationStatus: r.publication_status }));
}

async function findSimilarSources(name: string | null, acronym: string | null, exceptId: string | null) {
  if (!name) return [];
  const rows = await db.$queryRaw<{ slug: string; name: string; acronym: string | null; is_public: boolean }[]>`
    SELECT s.slug, s.name, s.acronym, s.is_public
    FROM sources s
    WHERE (s.id IS DISTINCT FROM ${exceptId}::uuid)
      AND (similarity(s.name, ${name}) > 0.35 OR (${acronym}::text IS NOT NULL AND lower(s.acronym) = lower(${acronym})))
    ORDER BY similarity(s.name, ${name}) DESC
    LIMIT 5`;
  return rows.map((r) => ({ slug: r.slug, name: r.name, acronym: r.acronym, isPublic: r.is_public }));
}

/** Public sources a reviewer can link a free-text reference to. */
export async function listPublicSourceOptions(actor: Actor) {
  if (!actor || !can(actor, "submission.review")) return [];
  return db.source.findMany({ where: { isPublic: true }, orderBy: { name: "asc" }, select: { id: true, name: true, acronym: true } });
}
