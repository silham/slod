import type { SubmissionStatus } from "@/generated/prisma/enums";

/**
 * Submission workflow rules (spec §7.4), in one place.
 * Contributors edit only DRAFT and NEEDS_CHANGES; review transitions arrive in M3.
 */
export const EDITABLE_STATUSES = ["DRAFT", "NEEDS_CHANGES"] as const satisfies readonly SubmissionStatus[];

export function isEditable(status: SubmissionStatus): boolean {
  return (EDITABLE_STATUSES as readonly SubmissionStatus[]).includes(status);
}

/** A contributor may delete a draft that has never been submitted. */
export function isDeletable(status: SubmissionStatus, submittedAt: Date | null): boolean {
  return status === "DRAFT" && submittedAt === null;
}

const CONTRIBUTOR_TRANSITIONS: Partial<Record<SubmissionStatus, SubmissionStatus[]>> = {
  DRAFT: ["SUBMITTED"],
  NEEDS_CHANGES: ["SUBMITTED"],
};

export function canContributorTransition(from: SubmissionStatus, to: SubmissionStatus): boolean {
  return CONTRIBUTOR_TRANSITIONS[from]?.includes(to) ?? false;
}
