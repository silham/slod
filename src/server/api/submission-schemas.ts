import { z } from "zod";
import { datasetDraftSchema, platformLinkSchema, sourceRefSchema, suggestionDraftSchema } from "@/server/modules/contributions/schemas";

/**
 * Request schemas of the submission API. Database-free, so the OpenAPI document
 * can be built from them. Strict: an unknown key is an error, never silently dropped.
 */

const SLUG = /^[a-z0-9][a-z0-9-]{0,199}$/;
const slug = z.string("invalid").regex(SLUG, "invalid");

/** Every field may also be `null`, which removes it from the draft. */
function nullable<T extends z.ZodRawShape>(shape: T): { [K in keyof T]: z.ZodNullable<T[K]> } {
  return Object.fromEntries(Object.entries(shape).map(([key, field]) => [key, (field as z.ZodType).nullable()])) as unknown as {
    [K in keyof T]: z.ZodNullable<T[K]>;
  };
}

const apiSource = z.strictObject({ ...sourceRefSchema.omit({ sourceId: true }).shape, source: slug.optional() });
const apiLink = z.strictObject(platformLinkSchema.shape);

/** Metadata of a dataset submission, as the API takes it: slugs instead of ids, unknown keys refused. */
export const datasetMetadataSchema = z.strictObject({
  ...nullable(datasetDraftSchema.omit({ categoryId: true, subcategoryId: true, sources: true, links: true }).shape),
  category: slug.nullable().optional(),
  subcategory: slug.nullable().optional(),
  sources: z.array(apiSource).max(10, "tooMany").nullable().optional(),
  links: z.array(apiLink).max(10, "tooMany").nullable().optional(),
});

/** Metadata of a government-source suggestion. */
export const suggestionMetadataSchema = z.strictObject({
  ...nullable(suggestionDraftSchema.omit({ existingSourceId: true }).shape),
  existingSource: slug.nullable().optional(),
});

export type ApiMetadata = Record<string, unknown>;
const metadataBody = z.record(z.string(), z.unknown(), "invalid");

export const SUBMISSION_TYPES = ["EXTERNAL_REPOSITORY", "DIRECT_UPLOAD", "GOVERNMENT_SOURCE"] as const;

export const createBodySchema = z.strictObject({
  type: z.enum(SUBMISSION_TYPES, "invalid").optional(),
  dataset: slug.optional(),
  metadata: metadataBody.optional(),
});
export const patchBodySchema = z.strictObject({ metadata: metadataBody });
export const repositoryBodySchema = z.strictObject({ url: z.string("required").trim().min(1, "required").max(2048, "tooLong") });
export const uploadBodySchema = z.strictObject({
  name: z.string("required").min(1, "required").max(1000, "tooLong"),
  size: z.number("invalid").int("invalid").positive("invalid"),
});
