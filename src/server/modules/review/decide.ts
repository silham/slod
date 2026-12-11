import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import type { SubmissionStatus } from "@/generated/prisma/enums";
import { can, type Actor } from "@/server/authz/policy";
import { db, type Tx } from "@/server/db";
import { recordAudit } from "@/server/lib/audit";
import { datasetSubmitSchema, fieldErrors, type FieldErrors } from "@/server/modules/contributions/schemas";
import { fail, isUuid, type Result } from "@/server/modules/contributions/service";
import { discardImage } from "@/server/modules/images/cleanup";
import { ApprovalError, approveDatasetUpdate, approveNewDataset, approveSuggestion } from "./approve";
import { checklistFor } from "./checklist";
import { decisionSchema, type DecisionInput } from "./schemas";

/**
 * Review decisions on submissions the actor did not make. Spec §12: reviewers
 * review (comment, request changes, reject); publishing is an editor's call,
 * so approval needs `dataset.publish` (datasets) or `source.manage` (source
 * suggestions). Every decision writes a review row, claims the submission's
 * status with a conditional update first (so of two concurrent decisions one
 * wins and the other gets "conflict"), and records its audit rows in the same
 * transaction.
 */

export const REVIEWABLE: SubmissionStatus[] = ["SUBMITTED", "UNDER_REVIEW"];

const NEXT_STATUS = {
  APPROVE: "APPROVED",
  REJECT: "REJECTED",
  REQUEST_CHANGES: "NEEDS_CHANGES",
  COMMENT: "UNDER_REVIEW",
} as const satisfies Record<DecisionInput["decision"], SubmissionStatus>;

/** Audit verbs; the first four are the ones the contributor's timeline shows. */
const AUDIT_ACTION = {
  APPROVE: "submission.approve",
  REJECT: "submission.reject",
  REQUEST_CHANGES: "submission.request_changes",
  COMMENT: "submission.comment",
} as const;

class Conflict extends Error {}

async function moveStatus(tx: Tx, actorId: string, id: string, from: SubmissionStatus, data: Prisma.SubmissionUpdateManyMutationInput) {
  const updated = await tx.submission.updateMany({ where: { id, status: from }, data });
  if (updated.count !== 1) throw new Conflict();
  if (from === "SUBMITTED") {
    await recordAudit(tx, {
      actorId,
      action: "submission.start_review",
      entityType: "submission",
      entityId: id,
      before: { status: "SUBMITTED" },
      after: { status: "UNDER_REVIEW" },
    });
  }
}

/** Claim a submitted item: SUBMITTED → UNDER_REVIEW, shown to the contributor as "review started". */
export async function startReview(actor: Actor, id: string): Promise<Result> {
  if (!actor || !can(actor, "submission.review") || !isUuid(id)) return fail("notFound");
  const s = await db.submission.findUnique({ where: { id }, select: { status: true, submitterId: true } });
  if (!s || s.status === "DRAFT") return fail("notFound");
  if (s.submitterId === actor.userId) return fail("ownSubmission");
  if (s.status !== "SUBMITTED") return fail("notReviewable");
  try {
    await db.$transaction((tx) => moveStatus(tx, actor.userId, id, "SUBMITTED", { status: "UNDER_REVIEW" }));
  } catch (error) {
    if (error instanceof Conflict) return fail("conflict");
    throw error;
  }
  return { ok: true };
}

/** Whether the actor may approve a submission of this type (the UI uses it to offer the choice). */
export function canApprove(actor: Actor, type: string): boolean {
  return can(actor, type === "GOVERNMENT_SOURCE" ? "source.manage" : "dataset.publish");
}

export type DecisionResult = Result<{ status: SubmissionStatus; datasetSlug?: string }>;

export async function decide(actor: Actor, id: string, raw: unknown): Promise<DecisionResult> {
  if (!actor || !can(actor, "submission.review") || !isUuid(id)) return fail("notFound");
  const parsed = decisionSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, errors: sourceErrorsByReference(fieldErrors(parsed.error), raw) };
  const input = parsed.data;

  const s = await db.submission.findUnique({
    where: { id },
    select: {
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
      inspectedUrl: true,
      suggestedSourceId: true,
      suggestedPublicationId: true,
      imageKey: true,
      files: {
        orderBy: { createdAt: "asc" },
        select: {
          id: true,
          status: true,
          originalName: true,
          storageKey: true,
          byteSize: true,
          detectedMimeType: true,
          checksumSha256: true,
          report: true,
        },
      },
    },
  });
  // Drafts are the contributor's private work: staff cannot see them either.
  if (!s || s.status === "DRAFT") return fail("notFound");
  if (s.submitterId === actor.userId) return fail("ownSubmission");
  if (!REVIEWABLE.includes(s.status)) return fail("notReviewable");

  const isSuggestion = s.type === "GOVERNMENT_SOURCE";
  if (input.decision === "APPROVE" && !canApprove(actor, s.type)) return fail("approveNeedsEditor");
  const errors: FieldErrors = {};
  let proposal: ReturnType<typeof datasetSubmitSchema.parse> | null = null;

  if (input.decision === "APPROVE") {
    for (const key of checklistFor(s.type)) {
      if (!input.checklist[key]?.passed) errors[`checklist.${key}`] = "mustPass";
    }
    if (!isSuggestion) {
      if (!input.verificationLevel && s.kind === "NEW") errors.verificationLevel = "required";
      const p = datasetSubmitSchema.safeParse(s.proposedMetadata);
      if (!p.success) errors._form = "proposalInvalid";
      else proposal = p.data;
      if (s.files.some((f) => ["PENDING_UPLOAD", "QUARANTINED", "VALIDATING"].includes(f.status))) errors._form = "filesStillProcessing";
      else if (s.kind === "NEW" && s.type === "DIRECT_UPLOAD" && !s.files.some((f) => f.status === "ACCEPTED")) {
        errors._form = "needsAcceptedFile";
      }
      if (s.kind === "NEW" && s.type === "EXTERNAL_REPOSITORY" && !s.repositoryUrl) errors._form = "repositoryMissing";
      if (s.kind === "UPDATE" && !s.datasetId) errors._form = "datasetMissing";
      if (proposal) {
        // The category may have been retired since the contributor submitted.
        const category = await db.category.findFirst({
          where: { id: proposal.categoryId, isActive: true, parentId: null },
          select: { children: { where: { isActive: true }, select: { id: true } } },
        });
        if (!category) errors.categoryId = "invalid";
        else if (proposal.subcategoryId && !category.children.some((c) => c.id === proposal!.subcategoryId)) {
          errors.subcategoryId = "invalid";
        }
      }
    }
  }
  if (Object.keys(errors).length) return { ok: false, errors };

  const status = NEXT_STATUS[input.decision];
  const final = input.decision !== "COMMENT";
  // Images left without an owner by this decision, removed once it has committed.
  const unused: (string | null)[] = [];
  try {
    const datasetSlug = await db.$transaction(async (tx) => {
      await moveStatus(tx, actor.userId, s.id, s.status, {
        status,
        ...(final ? { decisionNote: input.publicNote ?? null, decidedAt: new Date() } : {}),
      });
      const review = await tx.submissionReview.create({
        data: {
          submissionId: s.id,
          reviewerId: actor.userId,
          decision: input.decision,
          checklist: input.checklist as Prisma.InputJsonValue,
          publicNote: input.publicNote || null,
          internalNote: input.internalNote || null,
          verificationLevel: input.decision === "APPROVE" && !isSuggestion ? (input.verificationLevel ?? null) : null,
        },
        select: { id: true },
      });

      let slug: string | undefined;
      let datasetId: string | undefined;
      if (input.decision === "APPROVE") {
        if (isSuggestion) {
          await approveSuggestion(tx, actor.userId, s);
        } else {
          const ctx = {
            tx,
            reviewerId: actor.userId,
            note: input.publicNote!,
            proposal: proposal!,
            resolutions: input.sources,
            submission: {
              ...s,
              type: s.type as "EXTERNAL_REPOSITORY" | "DIRECT_UPLOAD",
              files: s.files.filter((f) => f.status === "ACCEPTED"),
            },
          };
          const result: { datasetId: string; slug: string; replacedImageKey?: string | null } =
            s.kind === "NEW"
              ? await approveNewDataset({ ...ctx, level: input.verificationLevel! })
              : await approveDatasetUpdate({
                  ...ctx,
                  datasetId: s.datasetId!,
                  level: input.verificationLevel ?? "COMMUNITY_SUBMITTED",
                  levelChanged: Boolean(input.verificationLevel),
                });
          slug = result.slug;
          datasetId = result.datasetId;
          unused.push(result.replacedImageKey ?? null);
          // The dataset owns the image now.
          if (s.imageKey) await tx.submission.update({ where: { id: s.id }, data: { imageKey: null } });
        }
      } else if (input.decision === "REJECT" && isSuggestion) {
        // The private records stay for the source-review history, out of every public list.
        if (s.suggestedSourceId) {
          await tx.source.updateMany({ where: { id: s.suggestedSourceId, isPublic: false }, data: { discoveryStatus: "ARCHIVED" } });
        }
        if (s.suggestedPublicationId) {
          await tx.publication.updateMany({
            where: { id: s.suggestedPublicationId, isPublic: false },
            data: { discoveryStatus: "ARCHIVED" },
          });
        }
      }

      if (input.decision === "REJECT" && s.imageKey) {
        await tx.submission.update({ where: { id: s.id }, data: { imageKey: null } });
        unused.push(s.imageKey);
      }

      if (datasetId && s.kind === "NEW") await tx.submission.update({ where: { id: s.id }, data: { datasetId } });
      await recordAudit(tx, {
        actorId: actor.userId,
        action: AUDIT_ACTION[input.decision],
        entityType: "submission",
        entityId: s.id,
        before: { status: s.status },
        after: { status, ...(datasetId ? { datasetId } : {}) },
        metadata: { reviewId: review.id },
      });
      return slug;
    });
    await Promise.all(unused.map(discardImage));
    return { ok: true, status, ...(datasetSlug ? { datasetSlug } : {}) };
  } catch (error) {
    if (error instanceof ApprovalError) return { ok: false, errors: error.errors };
    if (error instanceof Conflict) return fail("conflict");
    throw error;
  }
}

/**
 * Zod reports "sources.<position>.…"; the form (and approval errors) address a
 * resolution by the reference it resolves, "sources.<index>.…".
 */
function sourceErrorsByReference(errors: FieldErrors, raw: unknown): FieldErrors {
  const list = (raw as { sources?: unknown } | null)?.sources;
  if (!Array.isArray(list)) return errors;
  const out: FieldErrors = {};
  for (const [path, code] of Object.entries(errors)) {
    const m = /^sources\.(\d+)\.(.+)$/.exec(path);
    const index = m ? (list[Number(m[1])] as { index?: unknown } | undefined)?.index : undefined;
    out[m && typeof index === "number" ? `sources.${index}.${m[2]}` : path] = code;
  }
  return out;
}
