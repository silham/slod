"use server";

import { refresh, updateTag } from "next/cache";
import { CATALOGUE_TAG } from "@/server/modules/catalogue/queries";
import { redirect } from "@/i18n/navigation";
import { asLocale } from "@/i18n/routing";
import { TURNSTILE_FIELD } from "@/lib/turnstile";
import { getActor } from "@/server/auth/session";
import { verifyTurnstile } from "@/server/lib/turnstile";
import { datasetDraftFromForm, suggestionDraftFromForm } from "@/server/modules/contributions/form";
import {
  createSubmission,
  createUpdateSubmission,
  deleteDraft,
  getOwnSubmission,
  isUuid,
  saveDatasetDraft,
  saveSuggestionDraft,
  setRepositoryUrl,
  submitSubmission,
} from "@/server/modules/contributions/service";
import type { FieldErrors } from "@/server/modules/contributions/schemas";
import { completeUpload, removeFile, requestUpload } from "@/server/modules/contributions/uploads";
import { updateOwnProfile } from "@/server/modules/contributors/profile";

/**
 * Server actions for contributors. Each one re-reads the session and goes
 * through the contributions service, which checks permission and ownership
 * itself: nothing here trusts the client beyond the raw form fields.
 */

export type FormState = { ok: boolean; errors: FieldErrors; savedAt?: number };

const SUBMISSION_TYPES = ["EXTERNAL_REPOSITORY", "DIRECT_UPLOAD", "GOVERNMENT_SOURCE"] as const;

function field(form: FormData, key: string): string {
  const v = form.get(key);
  return typeof v === "string" ? v : "";
}

function localeOf(form: FormData) {
  return asLocale(field(form, "locale"));
}

export async function startSubmissionAction(form: FormData): Promise<void> {
  const type = field(form, "type");
  const locale = localeOf(form);
  if (!(SUBMISSION_TYPES as readonly string[]).includes(type)) redirect({ href: "/submit", locale });
  const result = await createSubmission(await getActor(), type as (typeof SUBMISSION_TYPES)[number]);
  if (!result.ok) redirect({ href: { pathname: "/submit", query: { error: result.errors._form ?? "generic" } }, locale });
  else redirect({ href: `/submit/${result.id}`, locale });
}

export async function proposeUpdateAction(form: FormData): Promise<void> {
  const locale = localeOf(form);
  const datasetId = field(form, "datasetId");
  const result = isUuid(datasetId) ? await createUpdateSubmission(await getActor(), datasetId) : null;
  if (!result?.ok) {
    redirect({ href: { pathname: "/dashboard/datasets", query: { error: result?.errors._form ?? "notFound" } }, locale });
  } else redirect({ href: `/submit/${result.id}`, locale });
}

/** Save the editable fields of a draft. The parser is chosen by the stored type, never by the client. */
async function save(form: FormData): Promise<FormState> {
  const actor = await getActor();
  const id = field(form, "id");
  const submission = await getOwnSubmission(actor, id);
  if (!submission) return { ok: false, errors: { _form: "notFound" } };
  const result =
    submission.type === "GOVERNMENT_SOURCE"
      ? await saveSuggestionDraft(actor, id, suggestionDraftFromForm(form))
      : await saveDatasetDraft(actor, id, datasetDraftFromForm(form));
  return result.ok ? { ok: true, errors: {}, savedAt: Date.now() } : { ok: false, errors: result.errors };
}

/**
 * The editor's single action: `intent=save` stores the draft (also used by
 * autosave), `intent=submit` stores it and then submits it for review.
 * Only a submit needs the bot check: its token is single-use.
 */
export async function editorAction(_prev: FormState, form: FormData): Promise<FormState> {
  const saved = await save(form);
  if (!saved.ok || field(form, "intent") !== "submit") return saved;
  if (!(await verifyTurnstile(field(form, TURNSTILE_FIELD)))) return { ok: false, errors: { _form: "captchaFailed" } };
  const id = field(form, "id");
  const result = await submitSubmission(await getActor(), id);
  if (!result.ok) return { ok: false, errors: result.errors };
  redirect({ href: { pathname: `/dashboard/submissions/${id}`, query: { submitted: "1" } }, locale: localeOf(form) });
  return { ok: true, errors: {} };
}

export async function setRepositoryUrlAction(_prev: FormState, form: FormData): Promise<FormState> {
  const result = await setRepositoryUrl(await getActor(), field(form, "id"), field(form, "repositoryUrl"));
  if (!result.ok) return { ok: false, errors: result.errors };
  refresh();
  return { ok: true, errors: {} };
}

export async function deleteDraftAction(form: FormData): Promise<void> {
  const locale = localeOf(form);
  const result = await deleteDraft(await getActor(), field(form, "id"));
  if (!result.ok) redirect({ href: { pathname: "/dashboard/submissions", query: { error: result.errors._form ?? "generic" } }, locale });
  else redirect({ href: "/dashboard/submissions", locale });
}

export async function updateProfileAction(_prev: FormState, form: FormData): Promise<FormState> {
  const optional = (key: string) => field(form, key).trim() || undefined;
  const result = await updateOwnProfile(await getActor(), {
    displayName: field(form, "displayName"),
    bio: optional("bio"),
    affiliationText: optional("affiliationText"),
    website: optional("website"),
    githubUsername: optional("githubUsername"),
    huggingfaceUsername: optional("huggingfaceUsername"),
    isPublic: form.get("isPublic") === "on",
  });
  if (!result.ok) return { ok: false, errors: result.errors };
  // Public contributor pages and dataset cards are cached: expire them so a
  // profile made private (or renamed) stops showing at once.
  updateTag(CATALOGUE_TAG);
  return { ok: true, errors: {}, savedAt: Date.now() };
}

// ── Uploads (called from the browser with plain arguments, not FormData) ─────

export async function requestUploadAction(submissionId: string, name: string, size: number) {
  return requestUpload(await getActor(), String(submissionId), { name, size });
}

export async function completeUploadAction(submissionId: string, fileId: string) {
  const result = await completeUpload(await getActor(), String(submissionId), String(fileId));
  refresh();
  return result;
}

export async function removeFileAction(submissionId: string, fileId: string) {
  const result = await removeFile(await getActor(), String(submissionId), String(fileId));
  refresh();
  return result;
}
