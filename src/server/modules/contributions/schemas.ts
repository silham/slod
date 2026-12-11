import { z } from "zod";
import { dataDictionaryFieldSchema } from "@/server/modules/catalogue/json-fields";
import { sameLink } from "@/lib/hosting";
import { checkUrlSyntax } from "@/server/lib/url-guard";
import { LICENSE_CHOICES } from "./licenses";

/**
 * Submission proposal schemas (spec §7.2).
 *
 * Drafts use the same field rules with every field optional, so a draft can
 * be saved half-finished but never holds malformed values. Submitting
 * re-validates with the strict schema on the server.
 *
 * Issue codes (the `message` of each issue) are translation keys under
 * `Submit.errors` in messages/*.json.
 */

const text = (max: number) => z.string().trim().max(max, "tooLong");
const requiredText = (min: number, max: number) => z.string().trim().min(min, "tooShort").max(max, "tooLong");
const optionalText = (max: number) => text(max).optional();

/** A stored contributor URL: http(s), no credentials, no internal hosts. Never fetched by the web app. */
export const publicUrl = z
  .string()
  .trim()
  .max(2048, "tooLong")
  .refine((v) => checkUrlSyntax(v).ok, "invalidUrl");

const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "invalidDate")
  .refine((v) => !Number.isNaN(Date.parse(v)), "invalidDate");

export const sourceRefSchema = z.object({
  sourceId: z.uuid("invalid").optional(),
  name: optionalText(300),
  url: publicUrl.optional(),
  publicationTitle: optionalText(500),
  publicationUrl: publicUrl.optional(),
  pageReference: optionalText(100),
  tableReference: optionalText(100),
});
export type SourceRef = z.infer<typeof sourceRefSchema>;

/** Another place the same dataset is published: Kaggle, Zenodo, a ministry portal, … */
export const platformLinkSchema = z.object({
  url: publicUrl,
  label: optionalText(100),
});
export type PlatformLink = z.infer<typeof platformLinkSchema>;

const datasetFields = {
  title: requiredText(3, 200),
  summary: requiredText(10, 300),
  description: requiredText(30, 20_000),
  useCases: optionalText(5_000),
  language: z.enum(["en", "si", "ta", "mul"], "invalid"),
  categoryId: z.uuid("required"),
  subcategoryId: z.uuid("invalid"),
  keywords: z.array(requiredText(1, 50)).max(20, "tooMany"),

  licenseId: z.enum(LICENSE_CHOICES, "required"),
  licenseName: optionalText(200),
  licenseUrl: publicUrl,
  attributionText: optionalText(2_000),
  redistributionNotes: optionalText(5_000),

  sources: z.array(sourceRefSchema).max(10, "tooMany"),
  originalSourceNotApplicable: z.boolean(),
  links: z.array(platformLinkSchema).max(10, "tooMany"),

  issuedDate: isoDate,
  temporalStart: isoDate,
  temporalEnd: isoDate,
  temporalCoverageNote: optionalText(500),
  geographicCoverage: optionalText(500),
  spatialGranularity: optionalText(200),

  extractionMethod: optionalText(10_000),
  transformationProcess: optionalText(10_000),
  cleaningProcedures: optionalText(10_000),
  assumptions: optionalText(10_000),
  limitations: optionalText(10_000),
  knownIssues: optionalText(10_000),

  dataDictionary: z.array(dataDictionaryFieldSchema).max(500, "tooMany"),
};

/** Draft: every field optional, each still validated. */
export const datasetDraftSchema = z.object(datasetFields).partial();
export type DatasetDraft = z.infer<typeof datasetDraftSchema>;

/** Submit: required fields present, plus cross-field rules. */
export const datasetSubmitSchema = z
  .object({
    ...datasetFields,
    useCases: datasetFields.useCases,
    language: datasetFields.language.default("en"),
    subcategoryId: datasetFields.subcategoryId.optional(),
    keywords: datasetFields.keywords.default([]),
    licenseUrl: publicUrl.optional(),
    sources: datasetFields.sources.default([]),
    originalSourceNotApplicable: z.boolean().default(false),
    links: datasetFields.links.default([]),
    issuedDate: isoDate.optional(),
    temporalStart: isoDate.optional(),
    temporalEnd: isoDate.optional(),
    dataDictionary: datasetFields.dataDictionary.default([]),
  })
  .superRefine((d, ctx) => {
    if (d.licenseId === "custom" && !d.licenseName) {
      ctx.addIssue({ code: "custom", path: ["licenseName"], message: "customLicenseNeedsName" });
    }
    if (d.licenseId === "unknown" && !d.redistributionNotes) {
      ctx.addIssue({ code: "custom", path: ["redistributionNotes"], message: "unknownLicenseNeedsNote" });
    }
    const hasSource = d.sources.some((s) => s.sourceId || s.name || s.url || s.publicationUrl);
    if (!hasSource && !d.originalSourceNotApplicable) {
      ctx.addIssue({ code: "custom", path: ["sources"], message: "sourceOrNotApplicable" });
    }
    d.links.forEach((link, i) => {
      if (d.links.slice(0, i).some((other) => sameLink(other.url, link.url))) {
        ctx.addIssue({ code: "custom", path: ["links", i, "url"], message: "duplicateLink" });
      }
    });
    if (d.temporalStart && d.temporalEnd && d.temporalStart > d.temporalEnd) {
      ctx.addIssue({ code: "custom", path: ["temporalEnd"], message: "endBeforeStart" });
    }
  });
export type DatasetProposal = z.infer<typeof datasetSubmitSchema>;

// ── Government source suggestions (spec §7.1 C) ──────────────────────────────

import { INSTITUTION_TYPES, PUBLICATION_TYPES, SUGGESTION_KINDS } from "./constants";
export { INSTITUTION_TYPES, PUBLICATION_TYPES, SUGGESTION_KINDS };

const suggestionFields = {
  kind: z.enum(SUGGESTION_KINDS, "required"),
  existingSourceId: z.uuid("invalid"),
  institutionName: requiredText(2, 300),
  institutionAcronym: optionalText(30),
  institutionWebsite: publicUrl,
  institutionType: z.enum(INSTITUTION_TYPES, "required"),
  publicationTitle: requiredText(3, 500),
  publicationUrl: publicUrl,
  publicationType: z.enum(PUBLICATION_TYPES, "required"),
  publicationYear: z.number().int("invalid").min(1900, "invalid").max(2100, "invalid"),
  notes: optionalText(5_000),
};

export const suggestionDraftSchema = z.object(suggestionFields).partial();
export type SuggestionDraft = z.infer<typeof suggestionDraftSchema>;

export const suggestionSubmitSchema = z
  .object(suggestionFields)
  .partial()
  .required({ kind: true })
  .superRefine((s, ctx) => {
    if (!s.existingSourceId) {
      for (const key of ["institutionName", "institutionWebsite", "institutionType"] as const) {
        if (!s[key]) ctx.addIssue({ code: "custom", path: [key], message: "required" });
      }
    }
    if (s.kind !== "INSTITUTION") {
      for (const key of ["publicationTitle", "publicationUrl", "publicationType"] as const) {
        if (!s[key]) ctx.addIssue({ code: "custom", path: [key], message: "required" });
      }
    }
  });
export type SuggestionProposal = z.infer<typeof suggestionSubmitSchema>;

// ── Validation result shape returned to forms ────────────────────────────────

/** Field path ("sources.0.url") -> error code. */
export type FieldErrors = Record<string, string>;

export function fieldErrors(error: z.ZodError): FieldErrors {
  const out: FieldErrors = {};
  for (const issue of error.issues) {
    const key = issue.path.join(".") || "_form";
    out[key] ??= issue.message;
  }
  return out;
}
