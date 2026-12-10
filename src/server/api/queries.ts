import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { db } from "@/server/db";
import { CATALOGUE_TAG } from "@/server/modules/catalogue/queries";
import { publicContributorWhere, publicSourceWhere, publishedDatasetWhere } from "@/server/modules/catalogue/published";

/** API-only queries: paginated directories and statistics, all in the published scope. */

const contributorScope = { ...publicContributorWhere, datasets: { some: publishedDatasetWhere } };

export async function listContributorsPage(page: number, pageSize: number) {
  "use cache";
  cacheLife("minutes");
  cacheTag(CATALOGUE_TAG);

  const [total, rows] = await Promise.all([
    db.contributorProfile.count({ where: contributorScope }),
    db.contributorProfile.findMany({
      where: contributorScope,
      orderBy: [{ displayName: "asc" }, { username: "asc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
      select: {
        username: true,
        displayName: true,
        bio: true,
        affiliationText: true,
        affiliationVerifiedAt: true,
        _count: { select: { datasets: { where: publishedDatasetWhere } } },
      },
    }),
  ]);
  return { total, items: rows.map(({ _count, ...p }) => ({ ...p, datasetCount: _count.datasets })) };
}

/** Catalogue statistics (§4.2), computed live from published records only. */
export async function getApiStatistics() {
  "use cache";
  cacheLife("minutes");
  cacheTag(CATALOGUE_TAG);

  const [datasets, contributors, sources, publications, categories, byLevel, byCategory] = await Promise.all([
    db.dataset.count({ where: publishedDatasetWhere }),
    db.contributorProfile.count({ where: contributorScope }),
    db.source.count({ where: publicSourceWhere }),
    db.publication.count({ where: { isPublic: true, source: publicSourceWhere } }),
    db.category.count({ where: { isActive: true, parentId: null } }),
    db.dataset.groupBy({ by: ["verificationLevel"], where: publishedDatasetWhere, _count: { _all: true } }),
    db.category.findMany({
      where: { isActive: true, parentId: null },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      select: { slug: true, name: true, _count: { select: { datasets: { where: publishedDatasetWhere } } } },
    }),
  ]);
  const levels = { COMMUNITY_SUBMITTED: 0, METADATA_REVIEWED: 0, DATA_VALIDATED: 0 };
  for (const row of byLevel) levels[row.verificationLevel] = row._count._all;
  return {
    datasets,
    contributors,
    sources,
    publications,
    categories,
    datasetsByVerificationLevel: levels,
    datasetsByCategory: byCategory.map((c) => ({ slug: c.slug, name: c.name, datasets: c._count.datasets })),
  };
}
