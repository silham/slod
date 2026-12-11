/** Spec §8.4: what a reviewer confirms before a dataset is approved. Keys are message keys under Admin.review.checklist. */
export const REVIEW_CHECKLIST = [
  "relevance",
  "titleDescription",
  "attribution",
  "originalSource",
  "licensing",
  "methodology",
  "structure",
  "misleadingClaims",
  "duplicates",
  "sensitiveData",
] as const;
export type ChecklistKey = (typeof REVIEW_CHECKLIST)[number];

/** Government-source suggestions are not datasets: only the provenance items apply. */
export const SUGGESTION_CHECKLIST = [
  "relevance",
  "originalSource",
  "duplicates",
  "sensitiveData",
] as const satisfies readonly ChecklistKey[];

export function checklistFor(type: string): readonly ChecklistKey[] {
  return type === "GOVERNMENT_SOURCE" ? SUGGESTION_CHECKLIST : REVIEW_CHECKLIST;
}

/** Verification levels a reviewer may assign when approving. DATA_VALIDATED needs documented checks (M4). */
export const APPROVAL_LEVELS = ["COMMUNITY_SUBMITTED", "METADATA_REVIEWED"] as const;
