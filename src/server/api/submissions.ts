import "server-only";
import type { SubmissionType } from "@/generated/prisma/enums";
import type { Actor } from "@/server/authz/policy";
import { db } from "@/server/db";
import { publicSourceWhere, publishedDatasetWhere } from "@/server/modules/catalogue/published";
import { normalizeDatasetDraft } from "@/server/modules/contributions/normalize";
import {
  getOwnSubmission,
  saveDatasetDraft,
  saveSuggestionDraft,
  type OwnSubmission,
  type Result,
} from "@/server/modules/contributions/service";
import { isEditable } from "@/server/modules/contributions/state";
import { datasetDraftSchema, fieldErrors, suggestionDraftSchema } from "@/server/modules/contributions/schemas";
import { issueDetails } from "./body";
import { datasetMetadataSchema, suggestionMetadataSchema, type ApiMetadata } from "./submission-schemas";
import { ApiError } from "./envelope";
import { errorMessage, toApiError } from "./service-errors";

/**
 * The boundary between the API and the contribution services.
 *
 * The services speak ids (UUIDs) and replace a whole draft on every save; the API
 * speaks slugs, which the public catalogue already uses, and edits a draft with
 * PATCH. This module translates both ways. It validates nothing the services
 * validate again: it only rejects what it cannot translate.
 */

type Detail = { field: string | null; code: string; message: string };
const problem = (field: string, code = "invalid"): Detail => ({ field, code, message: errorMessage(code) });
const invalid = (details: Detail[]) => new ApiError(422, "validation_failed", "Some fields are not valid.", details);

/** Check `metadata` against the schema for this type. Error fields are relative to `metadata`. */
export function parseMetadata(type: SubmissionType, raw: Record<string, unknown>): ApiMetadata {
  const result = (type === "GOVERNMENT_SOURCE" ? suggestionMetadataSchema : datasetMetadataSchema).safeParse(raw);
  if (!result.success) throw invalid(issueDetails(result.error));
  return result.data as ApiMetadata;
}

// ── Slugs ────────────────────────────────────────────────────────────────────
// Direct queries on purpose: the cached option lists in `options.ts` must never
// be called with per-request data.

const categoryIdBySlug = async (value: string) =>
  (await db.category.findFirst({ where: { slug: value, isActive: true, parentId: null }, select: { id: true } }))?.id ?? null;

const subcategoryIdBySlug = async (value: string, parentId: string) =>
  (await db.category.findFirst({ where: { slug: value, isActive: true, parentId }, select: { id: true } }))?.id ?? null;

const sourceIdBySlug = async (value: string) =>
  (await db.source.findFirst({ where: { slug: value, ...publicSourceWhere }, select: { id: true } }))?.id ?? null;

/** The id of a published dataset this user contributed, by slug. */
export async function ownPublishedDatasetId(userId: string, value: string): Promise<string | null> {
  return (
    (await db.dataset.findFirst({ where: { slug: value, ...publishedDatasetWhere, contributor: { userId } }, select: { id: true } }))?.id ??
    null
  );
}

// ── PATCH ────────────────────────────────────────────────────────────────────

/**
 * Apply a metadata patch to the stored draft: a shallow merge in which `null`
 * removes a key and arrays are replaced whole. Slugs become ids on the way in.
 * Throws a 422 naming every slug that does not resolve.
 */
export async function buildDraft(
  type: SubmissionType,
  stored: Record<string, unknown>,
  patch: ApiMetadata,
): Promise<Record<string, unknown>> {
  const merged: Record<string, unknown> = { ...stored };
  const problems: Detail[] = [];
  const handled = new Set(["category", "subcategory", "existingSource", "sources"]);

  for (const [key, value] of Object.entries(patch)) {
    if (handled.has(key) || value === undefined) continue;
    if (value === null) delete merged[key];
    else merged[key] = value;
  }

  if (type === "GOVERNMENT_SOURCE") {
    if ("existingSource" in patch) {
      const value = patch.existingSource as string | null;
      if (value === null) delete merged.existingSourceId;
      else {
        const id = await sourceIdBySlug(value);
        if (id) merged.existingSourceId = id;
        else problems.push(problem("existingSource"));
      }
    }
    if (problems.length) throw invalid(problems);
    return merged;
  }

  if ("category" in patch) {
    const value = patch.category as string | null | undefined;
    if (value === null) {
      delete merged.categoryId;
      delete merged.subcategoryId;
    } else if (value) {
      const id = await categoryIdBySlug(value);
      if (!id) problems.push(problem("category"));
      else {
        // A subcategory belongs to one category: a stale one must not survive a change of category.
        if (merged.categoryId !== id) delete merged.subcategoryId;
        merged.categoryId = id;
      }
    }
  }
  if ("subcategory" in patch) {
    const value = patch.subcategory as string | null | undefined;
    if (value === null) delete merged.subcategoryId;
    else if (value) {
      const parent = typeof merged.categoryId === "string" ? merged.categoryId : null;
      const id = parent ? await subcategoryIdBySlug(value, parent) : null;
      if (id) merged.subcategoryId = id;
      else problems.push(problem("subcategory"));
    }
  }
  if ("sources" in patch) {
    const rows = patch.sources as { source?: string; [key: string]: unknown }[] | null | undefined;
    if (rows === null) delete merged.sources;
    else if (rows) {
      merged.sources = await Promise.all(
        rows.map(async ({ source, ...rest }, index) => {
          if (source === undefined) return rest;
          const id = await sourceIdBySlug(source);
          if (!id) problems.push(problem(`sources.${index}.source`));
          return id ? { ...rest, sourceId: id } : rest;
        }),
      );
    }
  }
  if (problems.length) throw invalid(problems);
  return normalizeDatasetDraft(merged);
}

/** Reject a draft the services would refuse to save, before anything is created for it. */
export function assertDraftValid(type: SubmissionType, draft: Record<string, unknown>): void {
  const result = (type === "GOVERNMENT_SOURCE" ? suggestionDraftSchema : datasetDraftSchema).safeParse(draft);
  if (!result.success) throw toApiError(fieldErrors(result.error));
}

// ── Service glue ─────────────────────────────────────────────────────────────

/** A service result, or the API error it stands for. */
export function unwrap<T extends object>(result: Result<T>, rename: Record<string, string> = {}): { ok: true } & T {
  if (!result.ok) throw toApiError(result.errors, rename);
  return result;
}

/** The actor's own submission, or a 404: someone else's is indistinguishable from a missing one. */
export async function ownSubmission(actor: NonNullable<Actor>, id: string): Promise<OwnSubmission> {
  const submission = await getOwnSubmission(actor, id);
  if (!submission) throw toApiError({ _form: "notFound" });
  return submission;
}

/** Merge a parsed metadata patch into a submission's draft and save it. */
export async function patchDraft(actor: NonNullable<Actor>, submission: OwnSubmission, patch: ApiMetadata): Promise<void> {
  // Say "can no longer be changed" before anything about the fields: a 409 beats a 422 for a locked submission.
  if (!isEditable(submission.status)) throw toApiError({ _form: "notEditable" });
  const stored = (submission.proposedMetadata ?? {}) as Record<string, unknown>;
  const draft = await buildDraft(submission.type, stored, patch);
  const save = submission.type === "GOVERNMENT_SOURCE" ? saveSuggestionDraft : saveDatasetDraft;
  unwrap(await save(actor, submission.id, draft));
}
