import { z } from "zod";

/**
 * Dataset discovery parameters (spec §5). All state lives in URL query
 * parameters so searches can be shared and indexed. Invalid values are
 * dropped rather than causing errors.
 */

export const SORTS = ["relevance", "recent", "updated", "title"] as const;
export type Sort = (typeof SORTS)[number];

export const VERIFICATION_LEVELS = ["COMMUNITY_SUBMITTED", "METADATA_REVIEWED", "DATA_VALIDATED"] as const;
export const HOSTING_PROVIDERS = ["HUGGING_FACE", "GITHUB", "ZENODO", "HTTP", "SLOD"] as const;

export const PAGE_SIZE = 20;
export const MAX_PAGE = 500;

const slug = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9][a-z0-9-]{0,99}$/);
const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((s) => !Number.isNaN(Date.parse(`${s}T00:00:00Z`)));

function optional<T extends z.ZodType>(schema: T) {
  return z.preprocess((v) => (Array.isArray(v) ? v[0] : v), schema.optional().catch(undefined));
}

/**
 * The field definitions, shared by the lenient page schema below (invalid
 * values are dropped) and the strict API schema (invalid values are a 400),
 * so the two cannot drift.
 */
export const discoveryFields = {
  q: z
    .string()
    .trim()
    .max(200)
    .transform((s) => (s.length ? s : undefined)),
  category: slug,
  subcategory: slug,
  source: slug,
  contributor: slug,
  format: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9.+-]{1,20}$/),
  license: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9.+-]{1,64}$/),
  verification: z.enum(VERIFICATION_LEVELS),
  host: z.enum(HOSTING_PROVIDERS),
  publishedFrom: isoDate,
  publishedTo: isoDate,
  updatedFrom: isoDate,
  updatedTo: isoDate,
  geo: z.string().trim().max(100),
  year: z.coerce.number().int().min(1800).max(2200),
  sort: z.enum(SORTS),
  page: z.coerce.number().int().min(1).max(MAX_PAGE),
};

const f = discoveryFields;
export const discoverySchema = z.object({
  q: optional(f.q),
  category: optional(f.category),
  subcategory: optional(f.subcategory),
  source: optional(f.source),
  contributor: optional(f.contributor),
  format: optional(f.format),
  license: optional(f.license),
  verification: optional(f.verification),
  host: optional(f.host),
  publishedFrom: optional(f.publishedFrom),
  publishedTo: optional(f.publishedTo),
  updatedFrom: optional(f.updatedFrom),
  updatedTo: optional(f.updatedTo),
  geo: optional(f.geo),
  year: optional(f.year),
  sort: optional(f.sort),
  page: optional(f.page),
});

export type DiscoveryParams = z.infer<typeof discoverySchema>;

/** Normalised, fully-specified query used as the cache key. */
export type DiscoveryQuery = Omit<DiscoveryParams, "sort" | "page"> & { sort: Sort; page: number; pageSize?: number };

export function parseDiscoveryParams(raw: Record<string, string | string[] | undefined>): DiscoveryQuery {
  const parsed = discoverySchema.parse(raw);
  const sort: Sort = parsed.sort ?? (parsed.q ? "relevance" : "recent");
  return {
    ...parsed,
    // Relevance only makes sense with a query.
    sort: sort === "relevance" && !parsed.q ? "recent" : sort,
    page: parsed.page ?? 1,
  };
}

/** Serialise a query back to URL params, omitting defaults. */
export function toSearchParams(
  query: Partial<DiscoveryQuery>,
  overrides: Partial<Record<keyof DiscoveryQuery, string | number | undefined>> = {},
): URLSearchParams {
  const merged: Record<string, unknown> = { ...query, ...overrides };
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(merged)) {
    if (value === undefined || value === null || value === "") continue;
    if (key === "page" && Number(value) === 1) continue;
    if (key === "sort" && (value === "recent" || value === "relevance")) {
      // default sorts are implied
      if ((value === "relevance" && merged.q) || (value === "recent" && !merged.q)) continue;
    }
    params.set(key, String(value));
  }
  return params;
}

export function hasActiveFilters(query: DiscoveryQuery): boolean {
  return Object.entries(query).some(([key, value]) => key !== "sort" && key !== "page" && key !== "pageSize" && value !== undefined);
}

/**
 * Build a prefix tsquery string from free text: "rice pad" → "rice & pad:*".
 * Tokens are letters/digits plus combining marks (Sinhala and Tamil vowel
 * signs, virama), so the result is always valid
 * `to_tsquery` input (websearch_to_tsquery does not support prefixes).
 */
export function prefixTsQuery(q: string): string | null {
  const tokens =
    q
      .normalize("NFKC")
      .match(/[\p{L}\p{N}][\p{L}\p{N}\p{M}]*/gu)
      ?.slice(0, 8) ?? [];
  if (tokens.length === 0) return null;
  return tokens.map((t, i) => (i === tokens.length - 1 ? `${t}:*` : t)).join(" & ");
}

/** Escape LIKE metacharacters for a substring match. */
export function escapeLike(s: string): string {
  return s.replace(/[\\%_]/g, (c) => `\\${c}`);
}
