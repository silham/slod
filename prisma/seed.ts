/**
 * Seed script.
 *
 *   • Always: the 12 initial categories (spec §4.3) — real reference data.
 *   • Only with SEED_DEMO=true (never in production): demo contributors,
 *     sources, publications and datasets for local development and tests.
 *     Demo listings are illustrative; their repository URLs point at a
 *     placeholder "slod-demo" account and do not exist.
 *
 * Idempotent: safe to run repeatedly.
 */
import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient, type Prisma } from "../src/generated/prisma/client";

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DIRECT_DATABASE_URL ?? process.env.DATABASE_URL! }),
});

type CategorySeed = { slug: string; name: string; description: string; children?: { slug: string; name: string }[] };

const CATEGORIES: CategorySeed[] = [
  {
    slug: "agriculture",
    name: "Agriculture",
    description: "Crops, livestock, fisheries, food prices and land use.",
    children: [
      { slug: "crops", name: "Crops" },
      { slug: "food-prices", name: "Food prices" },
      { slug: "fisheries-livestock", name: "Fisheries and livestock" },
    ],
  },
  {
    slug: "economics-finance",
    name: "Economics and Finance",
    description: "National accounts, inflation, public finance, banking and external sector.",
    children: [
      { slug: "prices-inflation", name: "Prices and inflation" },
      { slug: "public-finance", name: "Public finance" },
      { slug: "monetary-banking", name: "Monetary and banking" },
    ],
  },
  { slug: "demographics", name: "Demographics", description: "Population, census, migration, households and vital statistics." },
  { slug: "education", name: "Education", description: "Schools, enrolment, examinations, universities and skills." },
  { slug: "health", name: "Health", description: "Public health, disease surveillance, health services and nutrition." },
  { slug: "environment", name: "Environment", description: "Climate, weather, natural resources, biodiversity and pollution." },
  { slug: "transport", name: "Transport", description: "Roads, rail, aviation, ports, vehicles and mobility." },
  { slug: "infrastructure", name: "Infrastructure", description: "Energy, water, telecommunications and public works." },
  { slug: "tourism", name: "Tourism", description: "Tourist arrivals, accommodation, earnings and attractions." },
  {
    slug: "government-public-administration",
    name: "Government and Public Administration",
    description: "Elections, administrative divisions, public services and governance.",
  },
  { slug: "industry-trade", name: "Industry and Trade", description: "Manufacturing, exports, imports, enterprises and labour markets." },
  { slug: "science-technology", name: "Science and Technology", description: "Research, innovation, ICT adoption and digital services." },
];

async function seedCategories() {
  for (const [i, c] of CATEGORIES.entries()) {
    const parent = await prisma.category.upsert({
      where: { slug: c.slug },
      update: { name: c.name, description: c.description, sortOrder: i, parentId: null },
      create: { slug: c.slug, name: c.name, description: c.description, sortOrder: i },
    });
    for (const [j, child] of (c.children ?? []).entries()) {
      await prisma.category.upsert({
        where: { slug: child.slug },
        update: { name: child.name, parentId: parent.id, sortOrder: j },
        create: { slug: child.slug, name: child.name, parentId: parent.id, sortOrder: j },
      });
    }
  }
  console.log(`✓ ${CATEGORIES.length} categories`);
}

// ── Demo data ───────────────────────────────────────────────────────────────

const DEMO_CONTRIBUTORS = [
  {
    email: "demo-nadeesha@example.org",
    name: "Nadeesha Perera",
    username: "nadeesha",
    bio: "Agricultural economist. Digitises price bulletins into tidy, documented tables.",
    github: "slod-demo",
    affiliation: "Independent researcher",
  },
  {
    email: "demo-arjun@example.org",
    name: "Arjun Selvaraj",
    username: "arjun-s",
    bio: "Data engineer interested in public finance and open government data.",
    github: "slod-demo",
    affiliation: "Graduate researcher",
  },
  {
    email: "demo-lanka-data-lab@example.org",
    name: "Lanka Data Lab",
    username: "lanka-data-lab",
    bio: "A volunteer group building reusable datasets about Sri Lanka.",
    github: "slod-demo",
    affiliation: null,
  },
];

const DEMO_SOURCES = [
  {
    slug: "department-of-census-and-statistics",
    name: "Department of Census and Statistics",
    acronym: "DCS",
    type: "GOVERNMENT_DEPARTMENT",
    website: "https://www.statistics.gov.lk",
    featured: true,
    categories: ["demographics", "economics-finance"],
    description:
      "The national statistics office of Sri Lanka, responsible for the census of population and housing and many official surveys.",
  },
  {
    slug: "central-bank-of-sri-lanka",
    name: "Central Bank of Sri Lanka",
    acronym: "CBSL",
    type: "CENTRAL_BANK",
    website: "https://www.cbsl.gov.lk",
    featured: true,
    categories: ["economics-finance"],
    description: "Sri Lanka's monetary authority. Publishes the Annual Economic Review, price indices and financial statistics.",
  },
  {
    slug: "hector-kobbekaduwa-agrarian-research-and-training-institute",
    name: "Hector Kobbekaduwa Agrarian Research and Training Institute",
    acronym: "HARTI",
    type: "RESEARCH_INSTITUTE",
    website: "https://www.harti.gov.lk",
    featured: true,
    categories: ["agriculture"],
    description:
      "Research institute that publishes agricultural market information, including daily and weekly food commodity price bulletins.",
  },
  {
    slug: "sri-lanka-tourism-development-authority",
    name: "Sri Lanka Tourism Development Authority",
    acronym: "SLTDA",
    type: "STATUTORY_BODY",
    website: "https://www.sltda.gov.lk",
    featured: true,
    categories: ["tourism"],
    description: "Statutory body that publishes monthly and annual tourism statistics.",
  },
  {
    slug: "department-of-meteorology",
    name: "Department of Meteorology",
    acronym: null,
    type: "GOVERNMENT_DEPARTMENT",
    website: "https://www.meteo.gov.lk",
    featured: false,
    categories: ["environment"],
    description: "Publishes weather observations, forecasts and climate summaries for Sri Lanka.",
  },
  {
    slug: "ministry-of-health",
    name: "Ministry of Health",
    acronym: "MoH",
    type: "GOVERNMENT_MINISTRY",
    website: "https://www.health.gov.lk",
    featured: false,
    categories: ["health"],
    description: "Publishes annual health bulletins and disease surveillance reports.",
  },
] as const;

type DemoDataset = {
  slug: string;
  title: string;
  summary: string;
  description: string;
  category: string;
  subcategory?: string;
  contributor: string;
  verification: "COMMUNITY_SUBMITTED" | "METADATA_REVIEWED" | "DATA_VALIDATED";
  host: "HUGGING_FACE" | "GITHUB" | "ZENODO" | "HTTP";
  repo: string;
  formats: string[];
  license: { id: string; name: string; url?: string } | null;
  keywords: string[];
  tags: string[];
  temporal?: [string, string];
  geo?: string;
  granularity?: string;
  sources: { source: string; publication?: string; page?: string; table?: string }[];
  publishedDaysAgo: number;
  updatedDaysAgo: number;
  featured?: number;
  archived?: boolean;
  dictionary?: { name: string; type: string; description: string; units?: string; allowedValues?: string }[];
  preview?: { columns: string[]; rows: (string | number | null)[][] };
};

const DEMO_PUBLICATIONS = [
  {
    key: "harti-weekly",
    source: "hector-kobbekaduwa-agrarian-research-and-training-institute",
    title: "Weekly Food Commodities Bulletin",
    type: "STATISTICAL_BULLETIN",
    year: 2024,
    format: "PDF",
  },
  {
    key: "cbsl-aer",
    source: "central-bank-of-sri-lanka",
    title: "Annual Economic Review",
    type: "ANNUAL_REPORT",
    year: 2023,
    format: "PDF",
  },
  {
    key: "dcs-census",
    source: "department-of-census-and-statistics",
    title: "Census of Population and Housing",
    type: "CENSUS",
    year: 2012,
    format: "PDF",
  },
  {
    key: "sltda-annual",
    source: "sri-lanka-tourism-development-authority",
    title: "Annual Statistical Report",
    type: "ANNUAL_REPORT",
    year: 2023,
    format: "PDF",
  },
  { key: "moh-bulletin", source: "ministry-of-health", title: "Annual Health Bulletin", type: "ANNUAL_REPORT", year: 2020, format: "PDF" },
] as const;

const CC_BY_4 = { id: "CC-BY-4.0", name: "Creative Commons Attribution 4.0", url: "https://creativecommons.org/licenses/by/4.0/" };
const ODBL = { id: "ODbL-1.0", name: "Open Data Commons Open Database License 1.0", url: "https://opendatacommons.org/licenses/odbl/1-0/" };

const DEMO_DATASETS: DemoDataset[] = [
  {
    slug: "sri-lanka-vegetable-prices",
    title: "Sri Lanka Vegetable Prices",
    summary:
      "Weekly retail and wholesale prices for common vegetables at major Sri Lankan markets, extracted from published commodity bulletins.",
    description:
      "Weekly prices (LKR per kg) for 20 vegetables at Colombo, Dambulla and other dedicated economic centres.\n\nEach row is one commodity, market and week. Values are transcribed from the published bulletin tables and checked against weekly averages.",
    category: "agriculture",
    subcategory: "food-prices",
    contributor: "nadeesha",
    verification: "DATA_VALIDATED",
    host: "HUGGING_FACE",
    repo: "https://huggingface.co/datasets/slod-demo/sri-lanka-vegetable-prices",
    formats: ["CSV", "PARQUET"],
    license: CC_BY_4,
    keywords: ["vegetables", "prices", "markets", "food"],
    tags: ["weekly", "time series"],
    temporal: ["2018-01-01", "2024-06-30"],
    geo: "National",
    granularity: "Market",
    sources: [
      { source: "hector-kobbekaduwa-agrarian-research-and-training-institute", publication: "harti-weekly", page: "2–3", table: "Table 1" },
    ],
    publishedDaysAgo: 40,
    updatedDaysAgo: 3,
    featured: 1,
    dictionary: [
      { name: "week_start", type: "date", description: "First day of the reporting week (Monday)." },
      {
        name: "market",
        type: "string",
        description: "Market or economic centre.",
        allowedValues: "Colombo (Pettah), Dambulla, Meegoda, Narahenpita",
      },
      { name: "commodity", type: "string", description: "Vegetable name in English." },
      { name: "price_type", type: "string", description: "Retail or wholesale.", allowedValues: "retail, wholesale" },
      { name: "price", type: "number", description: "Average price for the week.", units: "LKR per kg" },
    ],
    preview: {
      columns: ["week_start", "market", "commodity", "price_type", "price"],
      rows: [
        ["2024-06-03", "Dambulla", "Carrot", "wholesale", 310],
        ["2024-06-03", "Dambulla", "Beans", "wholesale", 420],
        ["2024-06-03", "Colombo (Pettah)", "Carrot", "retail", 380],
        ["2024-06-03", "Colombo (Pettah)", "Tomato", "retail", 290],
        ["2024-06-10", "Dambulla", "Carrot", "wholesale", 295],
      ],
    },
  },
  {
    slug: "colombo-consumer-price-index",
    title: "Colombo Consumer Price Index (CCPI)",
    summary: "Monthly CCPI headline and category indices with year-on-year inflation, compiled from official releases.",
    description:
      "Monthly index values for the Colombo Consumer Price Index by major expenditure group, with derived year-on-year and month-on-month inflation rates.",
    category: "economics-finance",
    subcategory: "prices-inflation",
    contributor: "arjun-s",
    verification: "METADATA_REVIEWED",
    host: "GITHUB",
    repo: "https://github.com/slod-demo/ccpi",
    formats: ["CSV", "JSON"],
    license: null,
    keywords: ["inflation", "CPI", "prices", "Colombo"],
    tags: ["monthly", "time series"],
    temporal: ["2015-01-01", "2024-05-31"],
    geo: "Colombo District",
    sources: [
      { source: "department-of-census-and-statistics" },
      { source: "central-bank-of-sri-lanka", publication: "cbsl-aer", table: "Table 4.1" },
    ],
    publishedDaysAgo: 120,
    updatedDaysAgo: 10,
    featured: 2,
  },
  {
    slug: "tourist-arrivals-by-country",
    title: "Tourist Arrivals by Country of Residence",
    summary: "Monthly international tourist arrivals to Sri Lanka by source country, transcribed from annual statistical reports.",
    description: "Arrivals by country of residence and month. Country names are standardised to ISO 3166-1.",
    category: "tourism",
    contributor: "lanka-data-lab",
    verification: "METADATA_REVIEWED",
    host: "ZENODO",
    repo: "https://zenodo.org/records/0000000",
    formats: ["CSV", "XLSX"],
    license: CC_BY_4,
    keywords: ["tourism", "arrivals", "visitors"],
    tags: ["monthly"],
    temporal: ["2010-01-01", "2023-12-31"],
    geo: "National",
    sources: [{ source: "sri-lanka-tourism-development-authority", publication: "sltda-annual", page: "14–22" }],
    publishedDaysAgo: 200,
    updatedDaysAgo: 60,
    featured: 3,
  },
  {
    slug: "population-by-ds-division-2012",
    title: "Population by Divisional Secretariat Division (2012 Census)",
    summary: "Population counts by sex and age group for every Divisional Secretariat division from the 2012 census.",
    description: "Census counts by DS division with standard division codes, suitable for joining to administrative boundary files.",
    category: "demographics",
    contributor: "lanka-data-lab",
    verification: "COMMUNITY_SUBMITTED",
    host: "GITHUB",
    repo: "https://github.com/slod-demo/census-2012-ds",
    formats: ["CSV"],
    license: ODBL,
    keywords: ["census", "population", "DS division"],
    tags: ["administrative divisions"],
    temporal: ["2012-01-01", "2012-12-31"],
    geo: "National",
    granularity: "Divisional Secretariat",
    sources: [{ source: "department-of-census-and-statistics", publication: "dcs-census", table: "Table A1" }],
    publishedDaysAgo: 15,
    updatedDaysAgo: 15,
  },
  {
    slug: "daily-rainfall-colombo",
    title: "Daily Rainfall — Colombo Observatory",
    summary: "Daily rainfall totals recorded at the Colombo meteorological station, digitised from published summaries.",
    description: "Daily precipitation in millimetres. Missing days are recorded as null rather than zero.",
    category: "environment",
    contributor: "arjun-s",
    verification: "COMMUNITY_SUBMITTED",
    host: "HUGGING_FACE",
    repo: "https://huggingface.co/datasets/slod-demo/colombo-rainfall",
    formats: ["PARQUET"],
    license: CC_BY_4,
    keywords: ["rainfall", "weather", "climate", "precipitation"],
    tags: ["daily", "time series"],
    temporal: ["2000-01-01", "2023-12-31"],
    geo: "Colombo District",
    sources: [{ source: "department-of-meteorology" }],
    publishedDaysAgo: 8,
    updatedDaysAgo: 2,
  },
  {
    slug: "dengue-cases-by-district",
    title: "Reported Dengue Cases by District",
    summary: "Monthly reported dengue cases for each of Sri Lanka's 25 districts, compiled from health bulletins.",
    description: "Case counts by district and month. Reporting practices changed in 2017; see limitations.",
    category: "health",
    contributor: "nadeesha",
    verification: "METADATA_REVIEWED",
    host: "HTTP",
    repo: "https://example.org/slod-demo/dengue-by-district",
    formats: ["CSV"],
    license: null,
    keywords: ["dengue", "disease surveillance", "districts"],
    tags: ["monthly"],
    temporal: ["2010-01-01", "2020-12-31"],
    geo: "National",
    granularity: "District",
    sources: [{ source: "ministry-of-health", publication: "moh-bulletin" }],
    publishedDaysAgo: 75,
    updatedDaysAgo: 30,
  },
  {
    slug: "government-revenue-and-expenditure",
    title: "Government Revenue and Expenditure",
    summary: "Annual central government revenue, expenditure and fiscal balance by economic classification.",
    description: "Annual fiscal operations in LKR million, with GDP ratios derived from official GDP series.",
    category: "economics-finance",
    subcategory: "public-finance",
    contributor: "arjun-s",
    verification: "COMMUNITY_SUBMITTED",
    host: "GITHUB",
    repo: "https://github.com/slod-demo/fiscal-operations",
    formats: ["CSV", "XLSX"],
    license: CC_BY_4,
    keywords: ["fiscal", "budget", "revenue", "expenditure"],
    tags: ["annual"],
    temporal: ["1990-01-01", "2023-12-31"],
    geo: "National",
    sources: [{ source: "central-bank-of-sri-lanka", publication: "cbsl-aer", table: "Table 6.1" }],
    publishedDaysAgo: 3,
    updatedDaysAgo: 3,
  },
  {
    slug: "paddy-production-by-season",
    title: "Paddy Production by Season and District (Archived)",
    summary: "Superseded listing kept for history. Archived datasets are not shown publicly.",
    description: "This listing was archived and replaced. It must never appear in public pages, search, stats or the API.",
    category: "agriculture",
    subcategory: "crops",
    contributor: "nadeesha",
    verification: "COMMUNITY_SUBMITTED",
    host: "GITHUB",
    repo: "https://github.com/slod-demo/paddy",
    formats: ["CSV"],
    license: CC_BY_4,
    keywords: ["paddy", "rice"],
    tags: [],
    sources: [{ source: "department-of-census-and-statistics" }],
    publishedDaysAgo: 300,
    updatedDaysAgo: 100,
    archived: true,
  },
];

function daysAgo(n: number) {
  return new Date(Date.now() - n * 86_400_000);
}

function slugify(s: string) {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

async function seedDemo() {
  // Contributors (no password/account rows: demo users cannot sign in).
  const profiles = new Map<string, string>();
  for (const c of DEMO_CONTRIBUTORS) {
    const user = await prisma.user.upsert({
      where: { email: c.email },
      update: { name: c.name },
      create: { email: c.email, name: c.name, emailVerified: true, role: "contributor" },
    });
    const profile = await prisma.contributorProfile.upsert({
      where: { userId: user.id },
      update: { displayName: c.name, bio: c.bio, affiliationText: c.affiliation },
      create: {
        userId: user.id,
        username: c.username,
        displayName: c.name,
        bio: c.bio,
        githubUsername: c.github,
        affiliationText: c.affiliation,
      },
    });
    profiles.set(c.username, profile.id);
  }

  // A reviewer for verification records.
  const reviewer = await prisma.user.upsert({
    where: { email: "demo-reviewer@example.org" },
    update: {},
    create: { email: "demo-reviewer@example.org", name: "Demo Reviewer", emailVerified: true, role: "reviewer" },
  });

  // Sources + publications.
  const categoryIds = new Map((await prisma.category.findMany({ select: { slug: true, id: true } })).map((c) => [c.slug, c.id]));
  const sourceIds = new Map<string, string>();
  for (const s of DEMO_SOURCES) {
    const data = {
      name: s.name,
      acronym: s.acronym,
      description: s.description,
      website: s.website,
      institutionType: s.type,
      isPublic: true,
      isFeatured: s.featured,
      discoveryStatus: "APPROVED" as const,
      lastReviewedAt: daysAgo(30),
    };
    const source = await prisma.source.upsert({ where: { slug: s.slug }, update: data, create: { slug: s.slug, ...data } });
    sourceIds.set(s.slug, source.id);
    for (const cat of s.categories) {
      const categoryId = categoryIds.get(cat)!;
      await prisma.sourceCategory.upsert({
        where: { sourceId_categoryId: { sourceId: source.id, categoryId } },
        update: {},
        create: { sourceId: source.id, categoryId },
      });
    }
  }

  const publicationIds = new Map<string, string>();
  for (const p of DEMO_PUBLICATIONS) {
    const sourceId = sourceIds.get(p.source)!;
    const source = DEMO_SOURCES.find((s) => s.slug === p.source)!;
    const existing = await prisma.publication.findFirst({ where: { sourceId, title: p.title } });
    const data = {
      sourceId,
      title: p.title,
      // Link to the institution's site rather than inventing a document URL.
      url: source.website,
      publicationType: p.type,
      publicationYear: p.year,
      documentFormat: p.format,
      isPublic: true,
      discoveryStatus: "APPROVED" as const,
    };
    const pub = existing
      ? await prisma.publication.update({ where: { id: existing.id }, data })
      : await prisma.publication.create({ data });
    publicationIds.set(p.key, pub.id);
  }

  // Datasets.
  for (const d of DEMO_DATASETS) {
    const data = {
      title: d.title,
      summary: d.summary,
      description: d.description,
      useCases: "Price monitoring, research, journalism and teaching.",
      keywords: d.keywords,
      publicationStatus: d.archived ? ("ARCHIVED" as const) : ("PUBLISHED" as const),
      archivedAt: d.archived ? daysAgo(10) : null,
      verificationLevel: d.verification,
      version: "1.1.0",
      categoryId: categoryIds.get(d.category)!,
      subcategoryId: d.subcategory ? categoryIds.get(d.subcategory)! : null,
      contributorId: profiles.get(d.contributor)!,
      creatorName: DEMO_CONTRIBUTORS.find((c) => c.username === d.contributor)!.name,
      publisherName: DEMO_SOURCES.find((s) => s.slug === d.sources[0]?.source)?.name ?? null,
      temporalStart: d.temporal ? new Date(d.temporal[0]) : null,
      temporalEnd: d.temporal ? new Date(d.temporal[1]) : null,
      geographicCoverage: d.geo ?? null,
      spatialGranularity: d.granularity ?? null,
      licenseId: d.license?.id ?? null,
      licenseName: d.license?.name ?? null,
      licenseUrl: d.license?.url ?? null,
      redistributionNotes: d.license
        ? null
        : "The original publication does not state reuse terms. Check with the publisher before redistributing.",
      extractionMethod: "Tables were transcribed from the published PDF using tabula-py, then checked manually against printed totals.",
      transformationProcess: "Reshaped from wide to long format; names standardised; units converted to a single unit per column.",
      cleaningProcedures: "Duplicate rows removed; obvious transcription errors corrected against row and column totals.",
      assumptions: "Values marked as provisional in the source are kept as published.",
      limitations: "Coverage depends on what the source published; some periods are missing.",
      knownIssues: null,
      dataDictionary: (d.dictionary ?? null) as Prisma.InputJsonValue | undefined,
      samplePreview: (d.preview ?? null) as Prisma.InputJsonValue | undefined,
      hostingProvider: d.host,
      repositoryUrl: d.repo,
      repositoryExternalId: d.repo.replace(/^https?:\/\/[^/]+\//, ""),
      publishedAt: daysAgo(d.publishedDaysAgo),
      issuedDate: daysAgo(d.publishedDaysAgo + 30),
    };
    const dataset = await prisma.dataset.upsert({
      where: { slug: d.slug },
      update: data,
      create: { slug: d.slug, ...data },
    });
    // updatedAt is @updatedAt; set it explicitly for realistic ordering.
    await prisma.$executeRaw`UPDATE datasets SET updated_at = ${daysAgo(d.updatedDaysAgo)} WHERE id = ${dataset.id}::uuid`;

    await prisma.datasetDistribution.deleteMany({ where: { datasetId: dataset.id } });
    for (const [i, format] of d.formats.entries()) {
      await prisma.datasetDistribution.create({
        data: {
          datasetId: dataset.id,
          title: `${d.title} (${format})`,
          format,
          kind: "DATA",
          hostingProvider: d.host,
          accessUrl: d.repo,
          sortOrder: i,
          availabilityStatus: "UNKNOWN",
        },
      });
    }

    await prisma.datasetSource.deleteMany({ where: { datasetId: dataset.id } });
    for (const [i, s] of d.sources.entries()) {
      await prisma.datasetSource.create({
        data: {
          datasetId: dataset.id,
          sourceId: sourceIds.get(s.source)!,
          publicationId: s.publication ? publicationIds.get(s.publication) : null,
          role: i === 0 ? "PRIMARY" : "SUPPLEMENTARY",
          pageReference: s.page ?? null,
          tableReference: s.table ?? null,
        },
      });
    }

    await prisma.datasetTag.deleteMany({ where: { datasetId: dataset.id } });
    for (const name of d.tags) {
      const tag = await prisma.tag.upsert({ where: { slug: slugify(name) }, update: {}, create: { slug: slugify(name), name } });
      await prisma.datasetTag.create({ data: { datasetId: dataset.id, tagId: tag.id } });
    }

    for (const [version, days, notes] of [
      ["1.0.0", d.publishedDaysAgo, "Initial publication."],
      ["1.1.0", d.updatedDaysAgo, "Added latest period and corrected two transcription errors."],
    ] as const) {
      await prisma.datasetVersion.upsert({
        where: { datasetId_version: { datasetId: dataset.id, version } },
        update: { publishedAt: daysAgo(days), releaseNotes: notes },
        create: {
          datasetId: dataset.id,
          version,
          releaseNotes: notes,
          publishedAt: daysAgo(days),
          snapshot: { title: d.title, version },
          approvedById: reviewer.id,
        },
      });
    }

    if (d.verification !== "COMMUNITY_SUBMITTED") {
      const exists = await prisma.verificationRecord.findFirst({ where: { datasetId: dataset.id } });
      if (!exists) {
        await prisma.verificationRecord.create({
          data: {
            datasetId: dataset.id,
            level: d.verification,
            previousLevel: "COMMUNITY_SUBMITTED",
            reviewerId: reviewer.id,
            rationale: "Provenance, licensing and documentation checked against the original publication.",
          },
        });
      }
    }

    if (d.verification === "DATA_VALIDATED") {
      const exists = await prisma.validationRun.findFirst({ where: { datasetId: dataset.id } });
      if (!exists) {
        await prisma.validationRun.create({
          data: {
            datasetId: dataset.id,
            datasetVersion: "1.1.0",
            status: "COMPLETED",
            validatorVersion: "0.1.0-demo",
            summary: { checks: 8, passed: 7, warnings: 1, failed: 0, skipped: 0, errors: 0, requiredFailed: 0 },
            startedAt: daysAgo(d.updatedDaysAgo),
            finishedAt: daysAgo(d.updatedDaysAgo),
            triggeredById: reviewer.id,
            results: {
              create: [
                // Demo only (SEED_DEMO): codes as the worker writes them; real runs replace these.
                { checkKey: "metadata_completeness", severity: "REQUIRED", outcome: "PASS", message: "metadata_complete" },
                { checkKey: "license_information", severity: "REQUIRED", outcome: "PASS", message: "licence_present" },
                {
                  checkKey: "file_readability",
                  severity: "REQUIRED",
                  outcome: "PASS",
                  message: "readable",
                  details: { rows: 1248, columns: 6 },
                },
                { checkKey: "encoding", severity: "OPTIONAL", outcome: "PASS", message: "utf8" },
                { checkKey: "schema_consistency", severity: "OPTIONAL", outcome: "PASS", message: "schema_matches_dictionary" },
                {
                  checkKey: "missing_values",
                  severity: "OPTIONAL",
                  outcome: "WARN",
                  message: "missing_values_high",
                  details: { overallPercent: 1.8, mostlyMissing: [{ name: "retail_price", percent: 62.5 }] },
                },
                { checkKey: "duplicate_records", severity: "OPTIONAL", outcome: "PASS", message: "no_duplicates" },
                { checkKey: "date_validity", severity: "OPTIONAL", outcome: "PASS", message: "dates_valid", details: { columns: 1 } },
              ],
            },
          },
        });
      }
    }

    if (d.featured) {
      await prisma.featuredDataset.upsert({
        where: { datasetId: dataset.id },
        update: { position: d.featured },
        create: { datasetId: dataset.id, position: d.featured, createdById: reviewer.id },
      });
    }
  }
  console.log(`✓ demo data: ${DEMO_CONTRIBUTORS.length} contributors, ${DEMO_SOURCES.length} sources, ${DEMO_DATASETS.length} datasets`);
}

async function main() {
  await seedCategories();
  if (process.env.SEED_DEMO === "true") {
    if (process.env.NODE_ENV === "production") {
      throw new Error("Refusing to seed demo data with NODE_ENV=production");
    }
    await seedDemo();
  } else {
    console.log("• SEED_DEMO is not 'true': skipping demo data");
  }
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
