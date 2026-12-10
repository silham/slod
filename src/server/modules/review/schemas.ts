import { z } from "zod";
import { INSTITUTION_TYPES, PUBLICATION_TYPES } from "@/server/modules/contributions/constants";
import { publicUrl } from "@/server/modules/contributions/schemas";
import { APPROVAL_LEVELS, REVIEW_CHECKLIST } from "./checklist";

const note = (max: number) => z.string().trim().max(max, "tooLong");

/**
 * How the reviewer resolves one free-text source reference in a proposal:
 * link an existing source, or create a new one with a real institution type.
 * `publicationType` is needed when the reference names a publication that is
 * not already recorded.
 */
export const sourceResolutionSchema = z.object({
  index: z.number().int().min(0).max(9),
  sourceId: z.uuid("invalid").optional(),
  newSource: z
    .object({
      name: z.string().trim().min(2, "tooShort").max(300, "tooLong"),
      acronym: note(30).optional(),
      website: publicUrl.optional(),
      institutionType: z.enum(INSTITUTION_TYPES, "required"),
    })
    .optional(),
  publicationType: z.enum(PUBLICATION_TYPES, "required").optional(),
});
export type SourceResolution = z.infer<typeof sourceResolutionSchema>;

export const decisionSchema = z
  .object({
    decision: z.enum(["APPROVE", "REJECT", "REQUEST_CHANGES", "COMMENT"], "required"),
    // Shown to the contributor. Required for every decision except a comment.
    publicNote: note(5_000).optional(),
    // Staff only; never shown to the contributor.
    internalNote: note(5_000).optional(),
    checklist: z.partialRecord(z.enum(REVIEW_CHECKLIST), z.object({ passed: z.boolean(), note: note(1_000).optional() })).default({}),
    verificationLevel: z.enum(APPROVAL_LEVELS, "invalid").optional(),
    sources: z.array(sourceResolutionSchema).max(10).default([]),
  })
  .superRefine((d, ctx) => {
    if (d.decision !== "COMMENT" && !d.publicNote) ctx.addIssue({ code: "custom", path: ["publicNote"], message: "noteRequired" });
    if (d.decision === "COMMENT" && !d.internalNote && !d.publicNote) {
      ctx.addIssue({ code: "custom", path: ["internalNote"], message: "noteRequired" });
    }
  });
export type DecisionInput = z.infer<typeof decisionSchema>;
