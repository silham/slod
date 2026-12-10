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

/** Fields `isContributorProfilePublic` needs, for selects that embed a contributor. */
export const contributorVisibilitySelect = { isPublic: true, user: { select: { banned: true } } } as const;

/** Row-level twin of `publicContributorWhere`: may this contributor be linked to and named by username? */
export function isContributorProfilePublic(c: { isPublic: boolean; user: { banned: boolean | null } }): boolean {
  return c.isPublic && !c.user.banned;
}

/** Raw-SQL twin of `publicContributorWhere`. Alias `cp` for contributor_profiles. */
export const PUBLIC_CONTRIBUTOR_SQL = `cp.is_public AND NOT EXISTS (SELECT 1 FROM users u WHERE u.id = cp.user_id AND u.banned)`;
