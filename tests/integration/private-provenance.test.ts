import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/server/db";
import {
  getCatalogueStats,
  getPrerenderDirectorySlugs,
  getPublishedDataset,
  getSourceBySlug,
  listSources,
} from "@/server/modules/catalogue/queries";
import { publicRecordExists } from "@/server/modules/catalogue/record-exists";
import { parseDiscoveryParams } from "@/server/modules/discovery/params";
import { getFilterOptions, searchDatasets } from "@/server/modules/discovery/search";

/**
 * Private sources and publications (isPublic = false: internal sourcing
 * workflow) must never surface through a published dataset's provenance,
 * which feeds both the Sources section and the JSON-LD `isBasedOn`.
 *
 * Creates its own fixtures on a published demo dataset and removes them.
 */

const TAG = `it-private-${Date.now()}`;
/** A made-up word that appears only in the private source's name. */
const SECRET_WORD = "zyqorvaltine";
let datasetSlug: string;
let publicSourceCountBefore: number;
const ids = { privateSource: "", publicSource: "", privatePub: "", publicPub: "", links: [] as string[] };

beforeAll(async () => {
  const dataset = await db.dataset.findFirst({ where: { publicationStatus: "PUBLISHED" }, select: { id: true, slug: true } });
  if (!dataset) throw new Error("Expected the demo seed (SEED_DEMO=true) to include a PUBLISHED dataset.");
  datasetSlug = dataset.slug;
  publicSourceCountBefore = (await getCatalogueStats()).sources;

  const privateSource = await db.source.create({
    data: { slug: `${TAG}-src-private`, name: `${TAG} ${SECRET_WORD} private source`, institutionType: "OTHER", isPublic: false },
  });
  const publicSource = await db.source.create({
    data: { slug: `${TAG}-src-public`, name: `${TAG} public source`, institutionType: "OTHER", isPublic: true },
  });
  const privatePub = await db.publication.create({
    data: {
      sourceId: publicSource.id,
      title: `${TAG} private publication`,
      url: "https://example.org/private.pdf",
      publicationType: "OTHER",
      isPublic: false,
    },
  });
  const publicPub = await db.publication.create({
    data: {
      sourceId: publicSource.id,
      title: `${TAG} public publication`,
      url: "https://example.org/public.pdf",
      publicationType: "OTHER",
      isPublic: true,
    },
  });
  Object.assign(ids, {
    privateSource: privateSource.id,
    publicSource: publicSource.id,
    privatePub: privatePub.id,
    publicPub: publicPub.id,
  });

  // 1) private source; 2) public source + private publication; 3) public source + public publication.
  const links = await Promise.all([
    db.datasetSource.create({ data: { datasetId: dataset.id, sourceId: privateSource.id, role: "REFERENCE" } }),
    db.datasetSource.create({
      data: { datasetId: dataset.id, sourceId: publicSource.id, publicationId: privatePub.id, role: "REFERENCE" },
    }),
    db.datasetSource.create({
      data: { datasetId: dataset.id, sourceId: publicSource.id, publicationId: publicPub.id, role: "REFERENCE" },
    }),
  ]);
  ids.links = links.map((l) => l.id);
});

afterAll(async () => {
  await db.datasetSource.deleteMany({ where: { id: { in: ids.links } } });
  await db.publication.deleteMany({ where: { id: { in: [ids.privatePub, ids.publicPub].filter(Boolean) } } });
  await db.source.deleteMany({ where: { id: { in: [ids.privateSource, ids.publicSource].filter(Boolean) } } });
  await db.$disconnect();
});

describe("private provenance", () => {
  it("detail view omits links to private sources", async () => {
    const d = await getPublishedDataset(datasetSlug);
    expect(d).not.toBeNull();
    const sourceSlugs = d!.sources.map((s) => s.source.slug);
    expect(sourceSlugs).not.toContain(`${TAG}-src-private`);
    expect(sourceSlugs).toContain(`${TAG}-src-public`);
  });

  it("detail view keeps the public source but drops a private publication", async () => {
    const d = await getPublishedDataset(datasetSlug);
    const ours = d!.sources.filter((s) => s.source.slug === `${TAG}-src-public`);
    expect(ours).toHaveLength(2);
    const titles = ours.map((s) => s.publication?.title ?? null);
    expect(titles).toContain(`${TAG} public publication`);
    expect(titles).toContain(null);
    expect(titles).not.toContain(`${TAG} private publication`);
    // The internal visibility flag itself is not exposed to the page.
    for (const s of ours) if (s.publication) expect(s.publication).not.toHaveProperty("isPublic");
  });

  it("no private publication URL reaches what JSON-LD isBasedOn is built from", async () => {
    const d = await getPublishedDataset(datasetSlug);
    const urls = d!.sources.flatMap((s) => (s.publication ? [s.publication.url] : []));
    expect(urls).toContain("https://example.org/public.pdf");
    expect(urls).not.toContain("https://example.org/private.pdf");
  });

  it("private source has no public page and is not listed among a public source's publications", async () => {
    expect(await getSourceBySlug(`${TAG}-src-private`)).toBeNull();
    expect(await publicRecordExists("source", `${TAG}-src-private`)).toBe(false);
    const pub = await getSourceBySlug(`${TAG}-src-public`);
    const pubTitles = pub!.publications.map((p) => p.title);
    expect(pubTitles).toContain(`${TAG} public publication`);
    expect(pubTitles).not.toContain(`${TAG} private publication`);
  });

  it("private source name is not searchable and does not surface the linked dataset", async () => {
    const res = await searchDatasets(parseDiscoveryParams({ q: SECRET_WORD }));
    expect(res.items.map((i) => i.slug)).not.toContain(datasetSlug);
    expect(res.total).toBe(0);
  });

  it("private source is absent from filters, listings, stats and prerendering", async () => {
    const options = await getFilterOptions();
    expect(options.sources.map((o) => o.slug)).not.toContain(`${TAG}-src-private`);

    const filtered = await searchDatasets(parseDiscoveryParams({ source: `${TAG}-src-private` }));
    expect(filtered.total).toBe(0);

    expect((await listSources()).map((s) => s.slug)).not.toContain(`${TAG}-src-private`);
    expect((await getPrerenderDirectorySlugs()).sources).not.toContain(`${TAG}-src-private`);
    // Only the public fixture source is added to the count.
    expect((await getCatalogueStats()).sources).toBe(publicSourceCountBefore + 1);
  });

  it("search index follows a source's visibility changes", async () => {
    const find = async () => (await searchDatasets(parseDiscoveryParams({ q: SECRET_WORD }))).items.map((i) => i.slug);
    await db.source.update({ where: { id: ids.privateSource }, data: { isPublic: true } });
    try {
      expect(await find()).toContain(datasetSlug);
    } finally {
      await db.source.update({ where: { id: ids.privateSource }, data: { isPublic: false } });
    }
    expect(await find()).not.toContain(datasetSlug);
  });
});
