import "server-only";
import messages from "../../../messages/en.json";
import type { FieldErrors } from "@/server/modules/contributions/schemas";
import { ApiError } from "./envelope";

/**
 * Turn the contribution services' `FieldErrors` (field path → code) into the
 * API's errors. The mapping is by code, not by field: `rateLimited` can come back
 * under `repositoryUrl`, for example, and is still a 429.
 */

const CONFLICT = new Set(["notEditable", "notDeletable", "wrongType"]);

/** Field names as the API spells them: it speaks slugs, the services speak ids. */
export function apiFieldName(field: string, rename: Record<string, string> = {}): string | null {
  if (field === "_form") return null;
  if (field in rename) return rename[field];
  return field
    .replace(/^repositoryUrl$/, "repository")
    .replace(/^categoryId$/, "category")
    .replace(/^subcategoryId$/, "subcategory")
    .replace(/^existingSourceId$/, "existingSource")
    .replace(/^(sources\.\d+)\.sourceId$/, "$1.source");
}

const errorMessages = messages.Submit.errors as Record<string, string>;

export function errorMessage(code: string): string {
  return errorMessages[code] ?? errorMessages.generic ?? "This value is not valid.";
}

/**
 * `rename` maps a service field to the request-body field that caused it, for
 * routes whose body is spelled differently (`PUT /repository` takes `url`).
 */
export function toApiError(errors: FieldErrors, rename: Record<string, string> = {}): ApiError {
  const codes = Object.values(errors);
  if (codes.includes("notFound")) return new ApiError(404, "not_found", "No submission matches this path.");
  if (codes.includes("forbidden")) return new ApiError(403, "forbidden", "You are not allowed to do this.");
  const conflict = codes.find((c) => CONFLICT.has(c));
  if (conflict) {
    const message =
      conflict === "wrongType"
        ? "This request does not apply to this type of submission."
        : "This submission can no longer be changed. Only drafts and submissions that need changes can be edited.";
    return new ApiError(409, "conflict", message);
  }
  if (codes.includes("rateLimited")) return new ApiError(429, "rate_limited", errorMessage("rateLimited"));
  if (codes.includes("storageUnavailable")) return new ApiError(503, "unavailable", "File uploads are not available right now.");
  return new ApiError(
    422,
    "validation_failed",
    "Some fields are not valid.",
    Object.entries(errors).map(([field, code]) => ({ field: apiFieldName(field, rename), code, message: errorMessage(code) })),
  );
}
