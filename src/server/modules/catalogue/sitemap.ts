import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { db } from "@/server/db";
import { POLICY_SLUGS } from "@/server/modules/content/policy-slugs";
import { CATALOGUE_TAG } from "./queries";
import { publicContributorWhere, publicSourceWhere, publishedDatasetWhere } from "./published";

export type SitemapEntry = { path: string; lastModified?: Date };

/** One sitemap file holds at most 50,000 URLs; split with generateSitemaps before the catalogue gets near this. */
export const MAX_SITEMAP_DATASETS = 45_000;

const STATIC_PATHS = ["/", "/datasets", "/categories", "/sources", "/contributors", "/contribute", "/about", "/methodology", "/developers"];

/**
 * Every indexable public URL, drawn only from the published scope: published
 * datasets, active categories, public sources and public contributors with a
 * published dataset (the same scopes their pages use). Never submissions,
 * archived datasets, private sources or account pages.
 */
export async function getSitemapEntries(): Promise<SitemapEntry[]> {
  "use cache";
  cacheLife("hours");
  cacheTag(CATALOGUE_TAG);

  const [datasets, categories, sources, contributors] = await Promise.all([
    db.dataset.findMany({
      where: publishedDatasetWhere,
      orderBy: { updatedAt: "desc" },
      take: MAX_SITEMAP_DATASETS,
      select: { slug: true, updatedAt: true },
    }),
    db.category.findMany({ where: { isActive: true }, orderBy: { slug: "asc" }, select: { slug: true, updatedAt: true } }),
    db.source.findMany({ where: publicSourceWhere, orderBy: { slug: "asc" }, select: { slug: true, updatedAt: true } }),
    db.contributorProfile.findMany({
      where: { ...publicContributorWhere, datasets: { some: publishedDatasetWhere } },
      orderBy: { username: "asc" },
      select: { username: true, updatedAt: true },
    }),
  ]);

  return [
    ...STATIC_PATHS.map((path) => ({ path })),
    ...POLICY_SLUGS.map((slug) => ({ path: `/policies/${slug}` })),
    ...datasets.map((d) => ({ path: `/datasets/${d.slug}`, lastModified: d.updatedAt })),
    ...categories.map((c) => ({ path: `/categories/${c.slug}`, lastModified: c.updatedAt })),
    ...sources.map((s) => ({ path: `/sources/${s.slug}`, lastModified: s.updatedAt })),
    ...contributors.map((c) => ({ path: `/contributors/${c.username}`, lastModified: c.updatedAt })),
  ];
}
