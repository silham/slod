import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/server/db";
import {
  getCatalogueStats,
  getCategoryBySlug,
  getContributorByUsername,
  getFeaturedDatasets,
  getPrerenderDatasetSlugs,
  getPrerenderDirectorySlugs,
  getPublishedDataset,
  getHomeSources,
  getRecentDatasets,
  getRelatedDatasets,
  getSourceBySlug,
  getTopicTags,
  listCategories,
} from "@/server/modules/catalogue/queries";
import { getFilterOptions, searchDatasets } from "@/server/modules/discovery/search";
import { parseDiscoveryParams } from "@/server/modules/discovery/params";

/**
 * Archived datasets and unpublished records must be unreachable through every
 * public read path (plan: "published scope" invariant). Uses the demo seed,
 * which includes one ARCHIVED dataset.
 */

let archived: { id: string; slug: string; title: string; category: string; contributor: string; sources: string[] };
let publishedCount: number;

beforeAll(async () => {
  const row = await db.dataset.findFirst({
    where: { publicationStatus: "ARCHIVED" },
    select: {
      id: true,
      slug: true,
      title: true,
      category: { select: { slug: true } },
      contributor: { select: { username: true } },
      sources: { select: { source: { select: { slug: true } } } },
    },
  });
  if (!row) throw new Error("Expected the demo seed (SEED_DEMO=true) to include an ARCHIVED dataset.");
  archived = {
    id: row.id,
    slug: row.slug,
    title: row.title,
    category: row.category.slug,
    contributor: row.contributor.username,
    sources: row.sources.map((s) => s.source.slug),
  };
  publishedCount = await db.dataset.count({ where: { publicationStatus: "PUBLISHED" } });
  expect(publishedCount).toBeGreaterThan(0);
});

afterAll(async () => {
  await db.$disconnect();
});

const slugsOf = (items: { slug: string }[]) => items.map((i) => i.slug);

describe("published scope", () => {
  it("detail lookup returns null for an archived dataset", async () => {
    expect(await getPublishedDataset(archived.slug)).toBeNull();
  });

  it("search never returns archived datasets", async () => {
    const all = await searchDatasets(parseDiscoveryParams({}));
    expect(all.total).toBe(publishedCount);
    expect(slugsOf(all.items)).not.toContain(archived.slug);

    const byTitle = await searchDatasets(parseDiscoveryParams({ q: archived.title }));
    expect(slugsOf(byTitle.items)).not.toContain(archived.slug);

    const byCategory = await searchDatasets(parseDiscoveryParams({ category: archived.category }));
    expect(slugsOf(byCategory.items)).not.toContain(archived.slug);
  });

  it("statistics count published datasets only", async () => {
    const stats = await getCatalogueStats();
    expect(stats.datasets).toBe(publishedCount);
  });

  it("category counts and listings exclude archived datasets", async () => {
    const categories = await listCategories();
    const total = categories.reduce((sum, c) => sum + c.datasetCount, 0);
    expect(total).toBe(publishedCount);

    const category = await getCategoryBySlug(archived.category);
    expect(category).not.toBeNull();
    expect(slugsOf(category!.recent)).not.toContain(archived.slug);
    expect(category!.datasetCount).toBe(
      await db.dataset.count({ where: { publicationStatus: "PUBLISHED", category: { slug: archived.category } } }),
    );
  });

  it("source and contributor pages exclude archived datasets and their versions", async () => {
    for (const slug of archived.sources) {
      const source = await getSourceBySlug(slug);
      if (source) expect(slugsOf(source.datasets)).not.toContain(archived.slug);
    }
    const contributor = await getContributorByUsername(archived.contributor);
    expect(contributor).not.toBeNull();
    expect(slugsOf(contributor!.datasets)).not.toContain(archived.slug);
    expect(contributor!.history.map((h) => h.dataset.slug)).not.toContain(archived.slug);
  });

  it("home page lists and prerendering exclude archived datasets", async () => {
    const lists = await Promise.all([getFeaturedDatasets(50), getRecentDatasets("published", 50), getRecentDatasets("updated", 50)]);
    for (const list of lists) expect(slugsOf(list)).not.toContain(archived.slug);
    expect(await getPrerenderDatasetSlugs(500)).not.toContain(archived.slug);
  });

  it("related datasets never include archived records or the dataset itself", async () => {
    const sibling = await db.dataset.findFirst({
      where: { publicationStatus: "PUBLISHED", category: { slug: archived.category } },
      select: { id: true, slug: true },
    });
    if (sibling) {
      const related = await getRelatedDatasets(sibling.id, archived.category, 50);
      expect(slugsOf(related)).not.toContain(archived.slug);
      expect(slugsOf(related)).not.toContain(sibling.slug);
    }
    // Even asked from the archived record's own category, it stays out.
    expect(slugsOf(await getRelatedDatasets(archived.id, archived.category, 50))).not.toContain(archived.slug);
  });

  it("topic tags count published datasets only", async () => {
    const topics = await getTopicTags(50);
    for (const topic of topics) {
      const published = await db.dataset.count({
        where: { publicationStatus: "PUBLISHED", tags: { some: { tag: { slug: topic.slug } } } },
      });
      expect(topic.datasetCount, topic.slug).toBe(published);
      expect(topic.datasetCount).toBeGreaterThan(0);
    }
  });

  it("home source counts are published datasets only", async () => {
    for (const s of await getHomeSources(50)) {
      const published = await db.datasetSource.count({ where: { source: { slug: s.slug }, dataset: { publicationStatus: "PUBLISHED" } } });
      expect(s._count.datasets, s.slug).toBe(published);
    }
  });

  it("filter options are derived from published datasets only", async () => {
    const options = await getFilterOptions();
    expect(JSON.stringify(options)).not.toContain(archived.id);
  });

  it("contributor directory only lists contributors with published work", async () => {
    const { contributors } = await getPrerenderDirectorySlugs();
    for (const username of contributors) {
      const count = await db.dataset.count({ where: { publicationStatus: "PUBLISHED", contributor: { username } } });
      expect(count, username).toBeGreaterThan(0);
    }
  });
});

describe("search behaviour (demo seed)", () => {
  it("matches partial words", async () => {
    const result = await searchDatasets(parseDiscoveryParams({ q: "vegetab" }));
    expect(slugsOf(result.items)).toContain("sri-lanka-vegetable-prices");
  });

  it("tolerates small typos", async () => {
    const result = await searchDatasets(parseDiscoveryParams({ q: "vegitable" }));
    expect(slugsOf(result.items)).toContain("sri-lanka-vegetable-prices");
  });

  it("honours exclusions", async () => {
    const result = await searchDatasets(parseDiscoveryParams({ q: "prices -vegetable" }));
    expect(slugsOf(result.items)).not.toContain("sri-lanka-vegetable-prices");
  });

  it("matches source acronyms through the weighted vector", async () => {
    const result = await searchDatasets(parseDiscoveryParams({ q: "HARTI" }));
    expect(result.total).toBeGreaterThan(0);
  });

  it("returns an empty page beyond the last one without failing", async () => {
    const result = await searchDatasets(parseDiscoveryParams({ page: "400" }));
    expect(result.items).toHaveLength(0);
    expect(result.total).toBe(publishedCount);
  });
});
