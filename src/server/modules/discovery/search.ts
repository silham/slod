import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { Prisma } from "@/generated/prisma/client";
import { db } from "@/server/db";
import { CATALOGUE_TAG, datasetCardSelect, toCard, type DatasetCard } from "@/server/modules/catalogue/queries";
import {
  PUBLIC_CONTRIBUTOR_SQL,
  publicContributorWhere,
  publicSourceWhere,
  publishedDatasetWhere,
  PUBLISHED_DATASET_SQL,
} from "@/server/modules/catalogue/published";
import { escapeLike, PAGE_SIZE, prefixTsQuery, type DiscoveryQuery } from "./params";

export type SearchResult = {
  items: DatasetCard[];
  total: number;
  page: number;
  pageCount: number;
  pageSize: number;
};

/**
 * Full-text + filtered dataset search (spec §5.1–5.5), PostgreSQL only.
 *
 * Matching: websearch syntax ("quoted phrases", -exclusions, OR), a prefix
 * query on the last word for partial typing, a substring match on the title
 * (trigram-indexed) and trigram word similarity for small typos.
 * Ranking: ts_rank_cd over the weighted vector (title > keywords/tags >
 * description > names), plus title similarity.
 */
export async function searchDatasets(query: DiscoveryQuery): Promise<SearchResult> {
  "use cache";
  cacheLife("minutes");
  cacheTag(CATALOGUE_TAG);

  const conditions: Prisma.Sql[] = [Prisma.raw(PUBLISHED_DATASET_SQL)];
  let rankExpr: Prisma.Sql = Prisma.sql`0`;

  if (query.q) {
    const q = query.q;
    const qLower = q.toLowerCase();
    // Quoted phrases, -exclusions and OR are websearch syntax: honour them
    // exactly and skip the looser prefix/fuzzy matches, which would ignore them.
    const advanced = /"|(^|\s)-\S|\sor\s/i.test(q);
    const pfx = advanced ? null : prefixTsQuery(q);
    const ws = Prisma.sql`websearch_to_tsquery('english', ${q})`;
    const prefix = pfx ? Prisma.sql`to_tsquery('english', ${pfx})` : null;

    const matchParts: Prisma.Sql[] = [Prisma.sql`d.search_vector @@ ${ws}`];
    if (!advanced) {
      matchParts.push(
        Prisma.sql`lower(d.title) LIKE ${`%${escapeLike(qLower)}%`}`,
        Prisma.sql`word_similarity(${qLower}, lower(d.title)) >= 0.5`,
      );
    }
    if (prefix) matchParts.push(Prisma.sql`d.search_vector @@ ${prefix}`);
    conditions.push(Prisma.sql`(${Prisma.join(matchParts, " OR ")})`);

    rankExpr = prefix
      ? Prisma.sql`ts_rank_cd(d.search_vector, ${ws}) + 0.5 * ts_rank_cd(d.search_vector, ${prefix}) + word_similarity(${qLower}, lower(d.title))`
      : Prisma.sql`ts_rank_cd(d.search_vector, ${ws}) + word_similarity(${qLower}, lower(d.title))`;
  }

  if (query.category) {
    conditions.push(Prisma.sql`d.category_id = (SELECT id FROM categories WHERE slug = ${query.category})`);
  }
  if (query.subcategory) {
    conditions.push(Prisma.sql`d.subcategory_id = (SELECT id FROM categories WHERE slug = ${query.subcategory})`);
  }
  if (query.source) {
    conditions.push(Prisma.sql`EXISTS (
      SELECT 1 FROM dataset_sources ds JOIN sources s ON s.id = ds.source_id
      WHERE ds.dataset_id = d.id AND s.slug = ${query.source} AND s.is_public)`);
  }
  if (query.contributor) {
    conditions.push(
      Prisma.sql`d.contributor_id = (SELECT cp.id FROM contributor_profiles cp WHERE cp.username = ${query.contributor} AND ${Prisma.raw(PUBLIC_CONTRIBUTOR_SQL)})`,
    );
  }
  if (query.format) {
    conditions.push(Prisma.sql`EXISTS (
      SELECT 1 FROM dataset_distributions dd
      WHERE dd.dataset_id = d.id AND upper(dd.format) = ${query.format})`);
  }
  if (query.license) {
    conditions.push(Prisma.sql`d.license_id = ${query.license}`);
  }
  if (query.verification) {
    conditions.push(Prisma.sql`d.verification_level = ${query.verification}::"VerificationLevel"`);
  }
  if (query.host) {
    conditions.push(Prisma.sql`(d.hosting_provider = ${query.host}::"HostingProvider" OR EXISTS (
      SELECT 1 FROM dataset_distributions dd
      WHERE dd.dataset_id = d.id AND dd.hosting_provider = ${query.host}::"HostingProvider"))`);
  }
  if (query.publishedFrom) conditions.push(Prisma.sql`d.published_at >= ${query.publishedFrom}::date`);
  if (query.publishedTo) conditions.push(Prisma.sql`d.published_at < (${query.publishedTo}::date + 1)`);
  if (query.updatedFrom) conditions.push(Prisma.sql`d.updated_at >= ${query.updatedFrom}::date`);
  if (query.updatedTo) conditions.push(Prisma.sql`d.updated_at < (${query.updatedTo}::date + 1)`);
  if (query.geo) conditions.push(Prisma.sql`d.geographic_coverage = ${query.geo}`);
  if (query.year) {
    conditions.push(Prisma.sql`(d.temporal_start IS NOT NULL OR d.temporal_end IS NOT NULL)
      AND (d.temporal_start IS NULL OR d.temporal_start <= make_date(${query.year}::int, 12, 31))
      AND (d.temporal_end IS NULL OR d.temporal_end >= make_date(${query.year}::int, 1, 1))`);
  }

  const orderBy = {
    relevance: Prisma.sql`rank DESC, d.published_at DESC, d.id`,
    recent: Prisma.sql`d.published_at DESC, d.id`,
    updated: Prisma.sql`d.updated_at DESC, d.id`,
    title: Prisma.sql`lower(d.title) ASC, d.id`,
  }[query.sort];

  const pageSize = query.pageSize ?? PAGE_SIZE;
  const offset = (query.page - 1) * pageSize;
  const rows = await db.$queryRaw<{ id: string; total: bigint }[]>(Prisma.sql`
    SELECT d.id, COUNT(*) OVER () AS total, ${rankExpr} AS rank
    FROM datasets d
    WHERE ${Prisma.join(conditions, " AND ")}
    ORDER BY ${orderBy}
    LIMIT ${pageSize} OFFSET ${offset}
  `);

  let total = rows.length > 0 ? Number(rows[0].total) : 0;
  if (rows.length === 0 && query.page > 1) {
    // Past the last page: report the real total so pagination can recover.
    const [{ count }] = await db.$queryRaw<{ count: bigint }[]>(Prisma.sql`
      SELECT COUNT(*) AS count FROM datasets d WHERE ${Prisma.join(conditions, " AND ")}`);
    total = Number(count);
  }

  const ids = rows.map((r) => r.id);
  const cards = ids.length
    ? await db.dataset.findMany({ where: { id: { in: ids }, ...publishedDatasetWhere }, select: datasetCardSelect })
    : [];
  const byId = new Map(cards.map((c) => [c.id, c]));
  const items = ids.flatMap((id) => {
    const card = byId.get(id);
    return card ? [toCard(card)] : [];
  });

  return {
    items,
    total,
    page: query.page,
    pageSize,
    pageCount: Math.max(1, Math.ceil(total / pageSize)),
  };
}

export type FilterOptions = Awaited<ReturnType<typeof getFilterOptions>>;

/** Values for the filter controls, derived from published data only. */
export async function getFilterOptions() {
  "use cache";
  cacheLife("minutes");
  cacheTag(CATALOGUE_TAG);

  const [categories, sources, contributors, formats, licenses, geos, hosts] = await Promise.all([
    db.category.findMany({
      where: { isActive: true, parentId: null },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      select: {
        slug: true,
        name: true,
        children: { where: { isActive: true }, orderBy: { name: "asc" }, select: { slug: true, name: true } },
      },
    }),
    db.source.findMany({
      where: { ...publicSourceWhere, datasets: { some: { dataset: publishedDatasetWhere } } },
      orderBy: { name: "asc" },
      select: { slug: true, name: true },
    }),
    db.contributorProfile.findMany({
      where: { ...publicContributorWhere, datasets: { some: publishedDatasetWhere } },
      orderBy: { displayName: "asc" },
      select: { username: true, displayName: true },
    }),
    db.$queryRaw<{ format: string }[]>(Prisma.sql`
      SELECT DISTINCT upper(dd.format) AS format
      FROM dataset_distributions dd JOIN datasets d ON d.id = dd.dataset_id
      WHERE ${Prisma.raw(PUBLISHED_DATASET_SQL)} ORDER BY 1`),
    db.dataset.findMany({
      where: { ...publishedDatasetWhere, licenseId: { not: null } },
      distinct: ["licenseId"],
      orderBy: { licenseId: "asc" },
      select: { licenseId: true, licenseName: true },
    }),
    db.dataset.findMany({
      where: { ...publishedDatasetWhere, geographicCoverage: { not: null } },
      distinct: ["geographicCoverage"],
      orderBy: { geographicCoverage: "asc" },
      select: { geographicCoverage: true },
    }),
    db.$queryRaw<{ host: string }[]>(Prisma.sql`
      SELECT DISTINCT h AS host FROM (
        SELECT d.hosting_provider::text AS h FROM datasets d WHERE ${Prisma.raw(PUBLISHED_DATASET_SQL)} AND d.hosting_provider IS NOT NULL
        UNION
        SELECT dd.hosting_provider::text FROM dataset_distributions dd JOIN datasets d ON d.id = dd.dataset_id WHERE ${Prisma.raw(PUBLISHED_DATASET_SQL)}
      ) x ORDER BY 1`),
  ]);

  return {
    categories,
    sources,
    contributors,
    formats: formats.map((f) => f.format),
    licenses: licenses.map((l) => ({ id: l.licenseId as string, name: l.licenseName ?? (l.licenseId as string) })),
    geographies: geos.map((g) => g.geographicCoverage as string),
    hosts: hosts.map((h) => h.host),
  };
}
