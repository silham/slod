"use server";

import { updateTag } from "next/cache";
import { redirect } from "@/i18n/navigation";
import { asLocale } from "@/i18n/routing";
import { getActor } from "@/server/auth/session";
import { CATALOGUE_TAG } from "@/server/modules/catalogue/queries";
import { isUuid, type Result } from "@/server/modules/contributions/service";
import { setDatasetArchived, setDatasetFeatured, setVerificationLevel } from "@/server/modules/administration/datasets";
import { setIssueStatus } from "@/server/modules/administration/issues";
import { recordManualFinding, requestAvailabilityCheck, requestValidation } from "@/server/modules/administration/quality";
import { updatePublicationState, updateSourceState } from "@/server/modules/administration/sources";
import { setAffiliationVerified, setUserRole, setUserSuspended } from "@/server/modules/administration/users";

/**
 * Admin form actions. Plain forms (they work without JavaScript): each one
 * calls a service that checks permission and writes its audit row, then
 * redirects back with `?done=` or `?error=` for the page to show.
 */

function field(form: FormData, key: string): string {
  const v = form.get(key);
  return typeof v === "string" ? v : "";
}

function back(form: FormData, path: string, result: Result, done: string, publicChange = false): never {
  if (result.ok && publicChange) updateTag(CATALOGUE_TAG);
  const query = result.ok ? { done } : { error: Object.values(result.errors)[0] ?? "generic" };
  redirect({ href: { pathname: path, query }, locale: asLocale(field(form, "locale")) });
  throw new Error("unreachable");
}

export async function archiveDatasetAction(form: FormData): Promise<void> {
  const id = field(form, "id");
  const archived = field(form, "archived") === "true";
  const result = await setDatasetArchived(await getActor(), id, archived, field(form, "reason"));
  back(form, `/admin/datasets/${id}`, result, archived ? "archived" : "restored", true);
}

export async function featureDatasetAction(form: FormData): Promise<void> {
  const id = field(form, "id");
  const featured = field(form, "featured") === "true";
  const result = await setDatasetFeatured(await getActor(), id, featured);
  back(form, `/admin/datasets/${id}`, result, featured ? "featured" : "unfeatured", true);
}

export async function verificationLevelAction(form: FormData): Promise<void> {
  const id = field(form, "id");
  const result = await setVerificationLevel(await getActor(), id, { level: field(form, "level"), rationale: field(form, "rationale") });
  back(form, `/admin/datasets/${id}`, result, "level", true);
}

const flag = (form: FormData, key: string) => (form.has(key) ? field(form, key) === "true" : undefined);
const status = (form: FormData) => field(form, "discoveryStatus") || undefined;

export async function sourceStateAction(form: FormData): Promise<void> {
  const id = field(form, "id");
  const result = await updateSourceState(await getActor(), id, { isPublic: flag(form, "isPublic"), discoveryStatus: status(form) });
  back(form, `/admin/sources/${id}`, result, "saved", true);
}

export async function publicationStateAction(form: FormData): Promise<void> {
  const result = await updatePublicationState(await getActor(), field(form, "id"), {
    isPublic: flag(form, "isPublic"),
    discoveryStatus: status(form),
  });
  back(form, `/admin/sources/${field(form, "sourceId")}`, result, "saved", true);
}

export async function userRoleAction(form: FormData): Promise<void> {
  const id = field(form, "id");
  back(form, `/admin/users/${id}`, await setUserRole(await getActor(), id, field(form, "role")), "role");
}

export async function userSuspendAction(form: FormData): Promise<void> {
  const id = field(form, "id");
  const suspended = field(form, "suspended") === "true";
  const result = await setUserSuspended(await getActor(), id, suspended, field(form, "reason"));
  // A suspended contributor's public profile disappears.
  back(form, `/admin/users/${id}`, result, suspended ? "suspended" : "unsuspended", true);
}

export async function affiliationAction(form: FormData): Promise<void> {
  const id = field(form, "id");
  const verified = field(form, "verified") === "true";
  back(form, `/admin/users/${id}`, await setAffiliationVerified(await getActor(), id, verified), "affiliation", true);
}

export async function issueStatusAction(form: FormData): Promise<void> {
  const result = await setIssueStatus(await getActor(), field(form, "id"), {
    status: field(form, "status"),
    note: field(form, "note") || undefined,
  });
  back(form, "/admin/issues", result, "saved");
}

export async function validateDatasetAction(form: FormData): Promise<void> {
  const id = field(form, "id");
  const result = await requestValidation(await getActor(), id);
  // Reviewers re-run from a run's page (the dataset page needs editor rights): return there.
  const fromRun = field(form, "fromRun");
  back(form, isUuid(fromRun) ? `/admin/quality/${fromRun}` : `/admin/datasets/${id}`, result, "validationQueued");
}

export async function availabilityCheckAction(form: FormData): Promise<void> {
  const id = field(form, "id");
  back(form, `/admin/datasets/${id}`, await requestAvailabilityCheck(await getActor(), id), "availabilityQueued");
}

export async function manualFindingAction(form: FormData): Promise<void> {
  const id = field(form, "id");
  const result = await recordManualFinding(await getActor(), id, { outcome: field(form, "outcome"), note: field(form, "note") });
  back(form, `/admin/datasets/${id}`, result, "findingRecorded", true);
}
