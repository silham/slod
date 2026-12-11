import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import type { Prisma } from "@/generated/prisma/client";
import { datasetImageSrc } from "@/lib/images";
import { db } from "@/server/db";
import {
  contributorVisibilitySelect,
  publicContributorWhere,
  publicPublicationWhere,
  publicSourceWhere,
  publishedDatasetWhere,
} from "./published";

/**
 * Public catalogue reads. Every function here:
 *   • applies the published/public scopes (never returns submissions or
 *     archived records), and
 *   • is cached with `use cache` + the "catalogue" tag, so an approval or
 *     edit can refresh public pages with revalidateTag("catalogue").
 */

export const CATALOGUE_TAG = "catalogue";

// ── Shared selections ───────────────────────────────────────────────────────

export const datasetCardSelect = {
  id: true,
  slug: true,
  title: true,
  summary: true,
  verificationLevel: true,
  publishedAt: true,
  updatedAt: true,
  imageKey: true,
  category: { select: { slug: true, name: true, imageKey: true } },
  contributor: { select: { username: true, displayName: true, ...contributorVisibilitySelect } },
  sources: {
    where: { source: publicSourceWhere },
    orderBy: [{ role: "asc" }, { createdAt: "asc" }],
    take: 1,
    select: { source: { select: { slug: true, name: true, acronym: true } } },
  },
  distributions: { select: { format: true }, orderBy: { sortOrder: "asc" } },
} as const satisfies Prisma.DatasetSelect;

type RawCard = Prisma.DatasetGetPayload<{ select: typeof datasetCardSelect }>;

export type DatasetCard = Omit<RawCard, "sources" | "distributions" | "imageKey" | "category"> & {
  category: { slug: string; name: string };
  /** Preview image URL: the dataset's own, its category's, or a built-in default. */
  image: string;
  source: { slug: string; name: string; acronym: string | null } | null;
  formats: string[];
};

export function toCard(raw: RawCard): DatasetCard {
  const { sources, distributions, imageKey, category, ...rest } = raw;
  return {
    ...rest,
    category: { slug: category.slug, name: category.name },
    image: datasetImageSrc(raw.id, imageKey, category.imageKey),
    source: sources[0]?.source ?? null,
    formats: [...new Set(distributions.map((d) => d.format.toUpperCase()))],
  };
}

// ── Home ────────────────────────────────────────────────────────────────────

export type CatalogueStats = {
  datasets: number;
  contributors: number;
  sources: number;
  categories: number;
};

/** Live counts. Never hardcoded; zero is shown as zero. */
export async function getCatalogueStats(): Promise<CatalogueStats> {
  "use cache";
  cacheLife("minutes");
  cacheTag(CATALOGUE_TAG);

  const [datasets, contributors, sources, categories] = await Promise.all([
    db.dataset.count({ where: publishedDatasetWhere }),
    // Contributors = people with at least one published dataset.
    db.contributorProfile.count({
      where: { ...publicContributorWhere, datasets: { some: publishedDatasetWhere } },
    }),
    db.source.count({ where: publicSourceWhere }),
    db.category.count({ where: { isActive: true, parentId: null } }),
  ]);
  return { datasets, contributors, sources, categories };
}

export async function getFeaturedDatasets(limit = 3): Promise<DatasetCard[]> {
  "use cache";
  cacheLife("minutes");
  cacheTag(CATALOGUE_TAG);

  const now = new Date();
  const rows = await db.featuredDataset.findMany({
    where: {
      dataset: publishedDatasetWhere,
      featuredFrom: { lte: now },
      OR: [{ featuredUntil: null }, { featuredUntil: { gt: now } }],
    },
    orderBy: [{ position: "asc" }, { featuredFrom: "desc" }],
    take: limit,
    select: { dataset: { select: datasetCardSelect } },
  });
  return rows.map((r) => toCard(r.dataset));
}

export async function getRecentDatasets(order: "published" | "updated", limit = 6): Promise<DatasetCard[]> {
  "use cache";
  cacheLife("minutes");
  cacheTag(CATALOGUE_TAG);

  const rows = await db.dataset.findMany({
    where: publishedDatasetWhere,
    orderBy: order === "published" ? { publishedAt: "desc" } : { updatedAt: "desc" },
    take: limit,
    select: datasetCardSelect,
  });
  return rows.map(toCard);
}

/**
 * Sources for the homepage directory: featured institutions first, then the
 * rest alphabetically. Counts are published datasets only.
 */
export async function getHomeSources(limit = 8) {
  "use cache";
  cacheLife("minutes");
  cacheTag(CATALOGUE_TAG);

  return db.source.findMany({
    where: publicSourceWhere,
    orderBy: [{ isFeatured: "desc" }, { name: "asc" }],
    take: limit,
    select: {
      slug: true,
      name: true,
      acronym: true,
      institutionType: true,
      _count: { select: { datasets: { where: { dataset: publishedDatasetWhere } } } },
    },
  });
}

/**
 * Topics to browse by: the tags used by the most published datasets. Ranked by
 * how many published records carry them, never by usage, so they are not
 * presented as "popular".
 */
export async function getTopicTags(limit = 8) {
  "use cache";
  cacheLife("minutes");
  cacheTag(CATALOGUE_TAG);

  const where = { datasets: { some: { dataset: publishedDatasetWhere } } } satisfies Prisma.TagWhereInput;
  const rows = await db.tag.findMany({
    where,
    orderBy: [{ datasets: { _count: "desc" } }, { name: "asc" }],
    // Ordering counts every link; re-rank on the published count below.
    take: limit * 3,
    select: { slug: true, name: true, _count: { select: { datasets: { where: { dataset: publishedDatasetWhere } } } } },
  });
  return rows
    .map(({ _count, ...t }) => ({ ...t, datasetCount: _count.datasets }))
    .filter((t) => t.datasetCount > 0)
    .sort((x, y) => y.datasetCount - x.datasetCount || x.name.localeCompare(y.name))
    .slice(0, limit);
}

// ── Categories ──────────────────────────────────────────────────────────────

export async function listCategories() {
  "use cache";
  cacheLife("minutes");
  cacheTag(CATALOGUE_TAG);

  const categories = await db.category.findMany({
    where: { isActive: true, parentId: null },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    select: {
      id: true,
      slug: true,
      name: true,
      description: true,
      children: {
        where: { isActive: true },
        orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
        select: { slug: true, name: true },
      },
      _count: { select: { datasets: { where: publishedDatasetWhere } } },
    },
  });
  return categories.map(({ _count, ...c }) => ({ ...c, datasetCount: _count.datasets }));
}

export async function getCategoryBySlug(slug: string) {
  "use cache";
  cacheLife("minutes");
  cacheTag(CATALOGUE_TAG);

  const category = await db.category.findFirst({
    where: { slug, isActive: true },
    select: {
      id: true,
      slug: true,
      name: true,
      description: true,
      parent: { select: { slug: true, name: true } },
      children: {
        where: { isActive: true },
        orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
        select: {
          slug: true,
          name: true,
          _count: { select: { subcategoryDatasets: { where: publishedDatasetWhere } } },
        },
      },
    },
  });
  if (!category) return null;

  const isSub = category.parent !== null;
  const where: Prisma.DatasetWhereInput = {
    ...publishedDatasetWhere,
    ...(isSub ? { subcategoryId: category.id } : { categoryId: category.id }),
  };
  const [datasetCount, recent] = await Promise.all([
    db.dataset.count({ where }),
    db.dataset.findMany({ where, orderBy: { publishedAt: "desc" }, take: 6, select: datasetCardSelect }),
  ]);
  return {
    ...category,
    children: category.children.map(({ _count, ...c }) => ({ ...c, datasetCount: _count.subcategoryDatasets })),
    datasetCount,
    recent: recent.map(toCard),
  };
}

// ── Sources ─────────────────────────────────────────────────────────────────

export async function listSources() {
  "use cache";
  cacheLife("minutes");
  cacheTag(CATALOGUE_TAG);

  const sources = await db.source.findMany({
    where: publicSourceWhere,
    orderBy: { name: "asc" },
    select: {
      slug: true,
      name: true,
      acronym: true,
      description: true,
      institutionType: true,
      _count: {
        select: {
          datasets: { where: { dataset: publishedDatasetWhere } },
          publications: { where: publicPublicationWhere },
        },
      },
    },
  });
  return sources.map(({ _count, ...s }) => ({
    ...s,
    datasetCount: _count.datasets,
    publicationCount: _count.publications,
  }));
}

export async function getSourceBySlug(slug: string) {
  "use cache";
  cacheLife("minutes");
  cacheTag(CATALOGUE_TAG);

  const source = await db.source.findFirst({
    where: { ...publicSourceWhere, slug },
    select: {
      id: true,
      slug: true,
      name: true,
      acronym: true,
      description: true,
      website: true,
      institutionType: true,
      contactEmail: true,
      contactPhone: true,
      address: true,
      lastReviewedAt: true,
      categories: {
        where: { category: { isActive: true } },
        select: { category: { select: { slug: true, name: true } } },
      },
      publications: {
        where: publicPublicationWhere,
        orderBy: [{ publicationYear: "desc" }, { title: "asc" }],
        select: {
          id: true,
          title: true,
          url: true,
          publicationType: true,
          publicationYear: true,
          publicationDate: true,
          documentFormat: true,
          temporalStart: true,
          temporalEnd: true,
        },
      },
    },
  });
  if (!source) return null;

  const datasets = await db.dataset.findMany({
    where: { ...publishedDatasetWhere, sources: { some: { sourceId: source.id } } },
    orderBy: { publishedAt: "desc" },
    take: 24,
    select: datasetCardSelect,
  });
  return {
    ...source,
    categories: source.categories.map((c) => c.category),
    datasets: datasets.map(toCard),
  };
}

// ── Contributors ────────────────────────────────────────────────────────────

export async function listContributors() {
  "use cache";
  cacheLife("minutes");
  cacheTag(CATALOGUE_TAG);

  const rows = await db.contributorProfile.findMany({
    where: { ...publicContributorWhere, datasets: { some: publishedDatasetWhere } },
    orderBy: [{ datasets: { _count: "desc" } }, { displayName: "asc" }],
    take: 200,
    select: {
      username: true,
      displayName: true,
      bio: true,
      affiliationText: true,
      affiliationVerifiedAt: true,
      user: { select: { image: true } },
      _count: { select: { datasets: { where: publishedDatasetWhere } } },
    },
  });
  return rows.map(({ user, _count, ...p }) => ({ ...p, image: user.image, datasetCount: _count.datasets }));
}

export async function getContributorByUsername(username: string) {
  "use cache";
  cacheLife("minutes");
  cacheTag(CATALOGUE_TAG);

  const profile = await db.contributorProfile.findFirst({
    where: { ...publicContributorWhere, username },
    select: {
      id: true,
      username: true,
      displayName: true,
      bio: true,
      website: true,
      githubUsername: true,
      huggingfaceUsername: true,
      affiliationText: true,
      affiliationVerifiedAt: true,
      organization: { select: { name: true, website: true, verified: true } },
      createdAt: true,
      user: {
        select: {
          image: true,
          // The handle only: never select tokens here.
          accounts: {
            where: { providerId: "github", providerUsername: { not: null } },
            orderBy: { createdAt: "desc" },
            take: 1,
            select: { providerUsername: true },
          },
        },
      },
    },
  });
  if (!profile) return null;

  const [datasets, history] = await Promise.all([
    db.dataset.findMany({
      where: { ...publishedDatasetWhere, contributorId: profile.id },
      orderBy: { publishedAt: "desc" },
      select: datasetCardSelect,
    }),
    db.datasetVersion.findMany({
      where: { dataset: { ...publishedDatasetWhere, contributorId: profile.id } },
      orderBy: { publishedAt: "desc" },
      take: 20,
      select: {
        id: true,
        version: true,
        publishedAt: true,
        dataset: { select: { slug: true, title: true } },
      },
    }),
  ]);

  const { user, ...rest } = profile;
  const connectedGithub = user.accounts[0]?.providerUsername ?? null;
  return { ...rest, connectedGithub, image: user.image, datasets: datasets.map(toCard), history };
}

// ── Dataset detail ──────────────────────────────────────────────────────────

const datasetDetailSelect = {
  id: true,
  slug: true,
  title: true,
  summary: true,
  description: true,
  useCases: true,
  language: true,
  keywords: true,
  verificationLevel: true,
  version: true,
  creatorName: true,
  publisherName: true,
  issuedDate: true,
  sourceModifiedDate: true,
  temporalStart: true,
  temporalEnd: true,
  temporalCoverageNote: true,
  geographicCoverage: true,
  spatialGranularity: true,
  licenseId: true,
  licenseName: true,
  licenseUrl: true,
  attributionText: true,
  redistributionNotes: true,
  extractionMethod: true,
  transformationProcess: true,
  cleaningProcedures: true,
  assumptions: true,
  limitations: true,
  knownIssues: true,
  dataDictionary: true,
  samplePreview: true,
  hostingProvider: true,
  repositoryUrl: true,
  repositoryExternalId: true,
  publishedAt: true,
  updatedAt: true,
  category: { select: { slug: true, name: true } },
  subcategory: { select: { slug: true, name: true } },
  contributor: {
    select: {
      username: true,
      displayName: true,
      ...contributorVisibilitySelect,
      affiliationText: true,
      affiliationVerifiedAt: true,
    },
  },
  tags: { select: { tag: { select: { slug: true, name: true } } } },
  distributions: {
    orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    select: {
      id: true,
      title: true,
      description: true,
      kind: true,
      format: true,
      mediaType: true,
      hostingProvider: true,
      accessUrl: true,
      downloadUrl: true,
      byteSize: true,
      availabilityStatus: true,
      lastCheckedAt: true,
    },
  },
  sources: {
    // Only provenance from sources an editor has approved for listing.
    where: { source: publicSourceWhere },
    orderBy: [{ role: "asc" }, { createdAt: "asc" }],
    select: {
      id: true,
      role: true,
      pageReference: true,
      tableReference: true,
      notes: true,
      source: { select: { slug: true, name: true, acronym: true, isPublic: true } },
      publication: {
        select: {
          title: true,
          url: true,
          publicationYear: true,
          publicationType: true,
          documentFormat: true,
          isPublic: true,
        },
      },
    },
  },
  versions: {
    orderBy: { publishedAt: "desc" },
    select: { id: true, version: true, releaseNotes: true, publishedAt: true },
  },
  verificationRecords: {
    orderBy: { createdAt: "desc" },
    take: 1,
    select: { level: true, createdAt: true },
  },
  // The latest completed automated run; manual findings are loaded separately.
  validationRuns: {
    where: { status: "COMPLETED", kind: "AUTOMATED" },
    orderBy: { createdAt: "desc" },
    take: 1,
    select: {
      id: true,
      validatorVersion: true,
      datasetVersion: true,
      finishedAt: true,
      summary: true,
      results: {
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        select: {
          id: true,
          checkKey: true,
          outcome: true,
          severity: true,
          message: true,
          details: true,
          distribution: { select: { id: true, title: true, format: true } },
        },
      },
    },
  },
} as const satisfies Prisma.DatasetSelect;

type RawDatasetDetail = Prisma.DatasetGetPayload<{ select: typeof datasetDetailSelect }>;
type RawDatasetSource = RawDatasetDetail["sources"][number];
type PublicDatasetSource = Omit<RawDatasetSource, "publication"> & {
  publication: Omit<NonNullable<RawDatasetSource["publication"]>, "isPublic"> | null;
};
type QualityExtras = Awaited<ReturnType<typeof qualityExtras>>;
export type DatasetDetail = Omit<RawDatasetDetail, "sources"> & { sources: PublicDatasetSource[] } & QualityExtras;

/**
 * Reviewer findings (manual runs; the reviewer is not named publicly) and the
 * latest repository availability check, with the last time it was reachable.
 */
async function qualityExtras(datasetId: string, repositoryUrl: string | null) {
  const repoWhere = repositoryUrl ? { datasetId, url: repositoryUrl, distributionId: null } : null;
  const [findings, repositoryCheck, lastAvailableCheck] = await Promise.all([
    db.validationRun.findMany({
      where: { datasetId, kind: "MANUAL", status: "COMPLETED" },
      orderBy: { createdAt: "desc" },
      take: 10,
      select: {
        id: true,
        createdAt: true,
        datasetVersion: true,
        results: { take: 1, select: { id: true, outcome: true, message: true } },
      },
    }),
    repoWhere
      ? db.repositoryCheck.findFirst({ where: repoWhere, orderBy: { checkedAt: "desc" }, select: { status: true, checkedAt: true } })
      : null,
    repoWhere
      ? db.repositoryCheck.findFirst({
          where: { ...repoWhere, status: "AVAILABLE" },
          orderBy: { checkedAt: "desc" },
          select: { checkedAt: true },
        })
      : null,
  ]);
  return { findings, repositoryCheck, lastAvailableAt: lastAvailableCheck?.checkedAt ?? null };
}

/**
 * A published dataset by slug, or null (archived and unknown slugs alike).
 * Provenance is already reduced to public sources and public publications,
 * so every consumer (page, JSON-LD, API) gets the same safe view.
 */
export async function getPublishedDataset(slug: string): Promise<DatasetDetail | null> {
  "use cache";
  cacheLife("minutes");
  cacheTag(CATALOGUE_TAG, `dataset:${slug}`);

  const dataset = await db.dataset.findFirst({
    where: { ...publishedDatasetWhere, slug },
    select: datasetDetailSelect,
  });
  if (!dataset) return null;
  const extras = await qualityExtras(dataset.id, dataset.repositoryUrl);
  return {
    ...dataset,
    ...extras,
    sources: dataset.sources.map(({ publication, ...link }) => {
      if (!publication?.isPublic) return { ...link, publication: null };
      const { title, url, publicationYear, publicationType, documentFormat } = publication;
      return { ...link, publication: { title, url, publicationYear, publicationType, documentFormat } };
    }),
  };
}

/** Other published datasets in the same category, newest first. */
export async function getRelatedDatasets(datasetId: string, categorySlug: string, limit = 4): Promise<DatasetCard[]> {
  "use cache";
  cacheLife("minutes");
  cacheTag(CATALOGUE_TAG);

  const rows = await db.dataset.findMany({
    where: { ...publishedDatasetWhere, category: { slug: categorySlug }, id: { not: datasetId } },
    orderBy: { publishedAt: "desc" },
    take: limit,
    select: datasetCardSelect,
  });
  return rows.map(toCard);
}

/** Slugs to prerender at build time; a placeholder keeps Cache Components builds valid on an empty DB. */
export async function getPrerenderDatasetSlugs(limit = 50): Promise<string[]> {
  const rows = await db.dataset.findMany({
    where: publishedDatasetWhere,
    orderBy: { publishedAt: "desc" },
    take: limit,
    select: { slug: true },
  });
  return rows.map((r) => r.slug);
}

/** Directory slugs to prerender (uncached; build-time only). */
export async function getPrerenderDirectorySlugs() {
  const [categories, sources, contributors] = await Promise.all([
    db.category.findMany({ where: { isActive: true }, select: { slug: true } }),
    db.source.findMany({ where: publicSourceWhere, select: { slug: true }, take: 200 }),
    db.contributorProfile.findMany({
      where: { ...publicContributorWhere, datasets: { some: publishedDatasetWhere } },
      select: { username: true },
      take: 200,
    }),
  ]);
  return {
    categories: categories.map((c) => c.slug),
    sources: sources.map((s) => s.slug),
    contributors: contributors.map((c) => c.username),
  };
}

/** Cache Components needs at least one static param; the placeholder renders a 404. */
export function withPlaceholder<T extends string>(values: T[]): string[] {
  return values.length ? values : ["__placeholder__"];
}
