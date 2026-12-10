import "server-only";
import { z } from "zod";
import { discoveryFields as f, type DiscoveryQuery, type Sort } from "@/server/modules/discovery/params";
import { ApiError, DEFAULT_PAGE_SIZE, pagination } from "./http";

/**
 * Dataset list and search parameters: the same field definitions as the
 * /datasets page (so filters behave identically), but strict.
 */
export const datasetQueryShape = {
  q: f.q.optional(),
  category: f.category.optional(),
  subcategory: f.subcategory.optional(),
  source: f.source.optional(),
  contributor: f.contributor.optional(),
  format: f.format.optional(),
  license: f.license.optional(),
  verification: f.verification.optional(),
  host: f.host.optional(),
  publishedFrom: f.publishedFrom.optional(),
  publishedTo: f.publishedTo.optional(),
  updatedFrom: f.updatedFrom.optional(),
  updatedTo: f.updatedTo.optional(),
  geo: f.geo.optional(),
  year: f.year.optional(),
  sort: f.sort.optional(),
  ...pagination,
};

export type DatasetQueryInput = z.infer<z.ZodObject<typeof datasetQueryShape>>;

export function toDiscoveryQuery(input: DatasetQueryInput): DiscoveryQuery {
  const { sort: requested, page, pageSize, ...filters } = input;
  if (requested === "relevance" && !filters.q) {
    throw new ApiError(400, "invalid_parameter", "Some query parameters are not valid.", [
      { parameter: "sort", message: "Sorting by relevance needs a search query (q)." },
    ]);
  }
  const sort: Sort = requested ?? (filters.q ? "relevance" : "recent");
  return { ...filters, sort, page: page ?? 1, pageSize: pageSize ?? DEFAULT_PAGE_SIZE };
}

/** The query echoed into pagination links: everything but page and pageSize. */
export function linkQuery(input: DatasetQueryInput): Record<string, string | number | undefined> {
  return Object.fromEntries(Object.entries(input).filter(([key]) => key !== "page" && key !== "pageSize"));
}

const SLUG = /^[a-z0-9][a-z0-9-]{0,199}$/;
export function isSlug(value: string): boolean {
  return SLUG.test(value);
}
