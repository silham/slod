import { z } from "zod";

/**
 * Shapes of JSON columns on datasets. Validated on read so a malformed value
 * degrades to "not provided" instead of breaking the page.
 */

export const dataDictionaryFieldSchema = z.object({
  name: z.string().min(1).max(200),
  type: z.string().min(1).max(50),
  description: z.string().max(2000).optional().nullable(),
  units: z.string().max(100).optional().nullable(),
  allowedValues: z.string().max(2000).optional().nullable(),
});
export const dataDictionarySchema = z.array(dataDictionaryFieldSchema).max(500);
export type DataDictionaryField = z.infer<typeof dataDictionaryFieldSchema>;

const cell = z.union([z.string().max(500), z.number(), z.boolean(), z.null()]);
export const samplePreviewSchema = z
  .object({
    columns: z.array(z.string().max(200)).min(1).max(50),
    rows: z.array(z.array(cell)).max(20),
  })
  .refine((p) => p.rows.every((r) => r.length === p.columns.length), "row width must match columns");
export type SamplePreview = z.infer<typeof samplePreviewSchema>;

export function parseDataDictionary(value: unknown): DataDictionaryField[] {
  const parsed = dataDictionarySchema.safeParse(value);
  return parsed.success ? parsed.data : [];
}

export function parseSamplePreview(value: unknown): SamplePreview | null {
  const parsed = samplePreviewSchema.safeParse(value);
  return parsed.success && parsed.data.rows.length > 0 ? parsed.data : null;
}
