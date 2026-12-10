"use server";

import { updateTag } from "next/cache";
import { redirect } from "@/i18n/navigation";
import { asLocale } from "@/i18n/routing";
import { getActor } from "@/server/auth/session";
import { CATALOGUE_TAG } from "@/server/modules/catalogue/queries";
import type { FieldErrors } from "@/server/modules/contributions/schemas";
import { isUuid } from "@/server/modules/contributions/service";
import { decide, startReview } from "@/server/modules/review/decide";
import { decisionFromForm } from "@/server/modules/review/form";

/**
 * Review actions. The review service re-checks the session's permission,
 * the submission's state and self-review; nothing here trusts the form
 * beyond its raw fields.
 */

export type ReviewFormState = { ok: boolean; errors: FieldErrors };

function field(form: FormData, key: string): string {
  const v = form.get(key);
  return typeof v === "string" ? v : "";
}

export async function decideAction(_prev: ReviewFormState, form: FormData): Promise<ReviewFormState> {
  const id = field(form, "id");
  const locale = asLocale(field(form, "locale"));
  const result = await decide(await getActor(), id, decisionFromForm(form));
  if (!result.ok) return { ok: false, errors: result.errors };
  // Approval publishes a dataset or a source: public pages must show it now.
  if (result.status === "APPROVED") updateTag(CATALOGUE_TAG);
  redirect({ href: { pathname: `/admin/submissions/${id}`, query: { decided: result.status } }, locale });
  return { ok: true, errors: {} };
}

export async function startReviewAction(form: FormData): Promise<void> {
  const id = field(form, "id");
  const locale = asLocale(field(form, "locale"));
  if (!isUuid(id)) redirect({ href: "/admin/submissions", locale });
  const result = await startReview(await getActor(), id);
  const query: Record<string, string> = result.ok ? {} : { error: result.errors._form ?? "generic" };
  redirect({ href: { pathname: `/admin/submissions/${id}`, query }, locale });
}
