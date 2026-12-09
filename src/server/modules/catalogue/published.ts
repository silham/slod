import type { Prisma } from "@/generated/prisma/client";

/**
 * THE public visibility rule. Every public surface — pages, the REST API,
 * search, sitemap and statistics — must filter datasets through this scope.
 * Submissions are never public in any status; archived datasets are not
 * listed or served.
 */
export const publishedDatasetWhere = {
  publicationStatus: "PUBLISHED",
} as const satisfies Prisma.DatasetWhereInput;

/** Raw-SQL twin of `publishedDatasetWhere`, for $queryRaw search. Alias `d`. */
export const PUBLISHED_DATASET_SQL = `d.publication_status = 'PUBLISHED'`;

/** Public sources: approved for listing by an editor. */
export const publicSourceWhere = {
  isPublic: true,
} as const satisfies Prisma.SourceWhereInput;

export const publicPublicationWhere = {
  isPublic: true,
} as const satisfies Prisma.PublicationWhereInput;

/** Contributor profiles are public when opted in and their account is not banned. */
export const publicContributorWhere = {
  isPublic: true,
  user: { OR: [{ banned: false }, { banned: null }] },
} as const satisfies Prisma.ContributorProfileWhereInput;
