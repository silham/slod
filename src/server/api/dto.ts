import "server-only";
import { absoluteUrl } from "@/lib/site";
import type { DatasetCard, DatasetDetail } from "@/server/modules/catalogue/queries";
import { parseDataDictionary } from "@/server/modules/catalogue/json-fields";
import { isContributorProfilePublic } from "@/server/modules/catalogue/published";
import { apiUrl } from "./http";

/**
 * Public API representations. Every field is listed explicitly: nothing from
 * a query result is spread into a response, so a column added to a query for
 * a page never leaks through the API. No email addresses, account ids,
 * storage keys, submission ids, internal notes or reviewer names.
 */

/** Date-only values (coverage, issue dates) as YYYY-MM-DD. */
function day(d: Date | null | undefined): string | null {
  return d ? d.toISOString().slice(0, 10) : null;
}

function iso(d: Date | null | undefined): string | null {
  return d ? d.toISOString() : null;
}

function contributorRef(c: { username: string; displayName: string; isPublic: boolean; user: { banned: boolean | null } }) {
  // A contributor without a public profile (not opted in, or suspended) is credited by name only.
  return isContributorProfilePublic(c)
    ? { displayName: c.displayName, username: c.username, url: absoluteUrl(`/contributors/${c.username}`) }
    : { displayName: c.displayName, username: null, url: null };
}

export function datasetSummary(d: DatasetCard) {
  return {
    slug: d.slug,
    title: d.title,
    summary: d.summary,
    verificationLevel: d.verificationLevel,
    publishedAt: iso(d.publishedAt),
    updatedAt: iso(d.updatedAt),
    category: { slug: d.category.slug, name: d.category.name },
    contributor: contributorRef(d.contributor),
    source: d.source ? { slug: d.source.slug, name: d.source.name, acronym: d.source.acronym } : null,
    formats: d.formats,
    url: absoluteUrl(`/datasets/${d.slug}`),
    apiUrl: apiUrl(`/datasets/${d.slug}`),
  };
}

function runSummary(summary: unknown) {
  const s = summary && typeof summary === "object" ? (summary as Record<string, unknown>) : {};
  const n = (k: string) => (typeof s[k] === "number" ? (s[k] as number) : 0);
  return {
    checks: n("checks"),
    passed: n("passed"),
    warnings: n("warnings"),
    failed: n("failed"),
    skipped: n("skipped"),
    errors: n("errors"),
  };
}

export function datasetDetail(d: DatasetDetail) {
  const run = d.validationRuns[0] ?? null;
  return {
    slug: d.slug,
    title: d.title,
    summary: d.summary,
    description: d.description,
    useCases: d.useCases,
    language: d.language,
    keywords: d.keywords,
    tags: d.tags.map((t) => ({ slug: t.tag.slug, name: t.tag.name })),
    category: { slug: d.category.slug, name: d.category.name },
    subcategory: d.subcategory ? { slug: d.subcategory.slug, name: d.subcategory.name } : null,
    verificationLevel: d.verificationLevel,
    version: d.version,
    publishedAt: iso(d.publishedAt),
    updatedAt: iso(d.updatedAt),
    issued: day(d.issuedDate),
    sourceModified: day(d.sourceModifiedDate),
    creator: d.creatorName,
    publisher: d.publisherName,
    contributor: contributorRef(d.contributor),
    temporalCoverage: { start: day(d.temporalStart), end: day(d.temporalEnd), note: d.temporalCoverageNote },
    geographicCoverage: d.geographicCoverage,
    spatialGranularity: d.spatialGranularity,
    // No licence is ever assumed: null fields mean none was recorded.
    license: {
      id: d.licenseId,
      name: d.licenseName,
      url: d.licenseUrl,
      attribution: d.attributionText,
      redistributionNotes: d.redistributionNotes,
    },
    methodology: {
      extraction: d.extractionMethod,
      transformation: d.transformationProcess,
      cleaning: d.cleaningProcedures,
      assumptions: d.assumptions,
      limitations: d.limitations,
      knownIssues: d.knownIssues,
    },
    dataDictionary: parseDataDictionary(d.dataDictionary).map((f) => ({
      name: f.name,
      type: f.type,
      description: f.description ?? null,
      units: f.units ?? null,
      allowedValues: f.allowedValues ?? null,
    })),
    repository: d.repositoryUrl ? { provider: d.hostingProvider, url: d.repositoryUrl, externalId: d.repositoryExternalId } : null,
    distributions: d.distributions.map((x) => ({
      title: x.title,
      description: x.description,
      kind: x.kind,
      format: x.format,
      mediaType: x.mediaType,
      hostingProvider: x.hostingProvider,
      accessUrl: x.accessUrl,
      downloadUrl: x.downloadUrl,
      byteSize: x.byteSize === null ? null : Number(x.byteSize),
      availability: { status: x.availabilityStatus, lastCheckedAt: iso(x.lastCheckedAt) },
    })),
    // Other places the same dataset is published.
    alsoPublishedOn: d.links.map((l) => ({ url: l.url, provider: l.hostingProvider, label: l.label })),
    sources: d.sources.map((s) => ({
      role: s.role,
      pageReference: s.pageReference,
      tableReference: s.tableReference,
      notes: s.notes,
      source: {
        slug: s.source.slug,
        name: s.source.name,
        acronym: s.source.acronym,
        url: absoluteUrl(`/sources/${s.source.slug}`),
        apiUrl: apiUrl(`/sources/${s.source.slug}`),
      },
      publication: s.publication
        ? {
            title: s.publication.title,
            url: s.publication.url,
            year: s.publication.publicationYear,
            type: s.publication.publicationType,
            documentFormat: s.publication.documentFormat,
          }
        : null,
    })),
    quality: {
      latestValidation: run
        ? {
            finishedAt: iso(run.finishedAt),
            datasetVersion: run.datasetVersion,
            validatorVersion: run.validatorVersion,
            summary: runSummary(run.summary),
          }
        : null,
      repositoryCheck: d.repositoryCheck
        ? { status: d.repositoryCheck.status, checkedAt: iso(d.repositoryCheck.checkedAt), lastAvailableAt: iso(d.lastAvailableAt) }
        : null,
    },
    url: absoluteUrl(`/datasets/${d.slug}`),
    links: { versions: apiUrl(`/datasets/${d.slug}/versions`) },
  };
}

export function datasetVersions(d: DatasetDetail) {
  return d.versions.map((v) => ({ version: v.version, releaseNotes: v.releaseNotes, publishedAt: iso(v.publishedAt) }));
}

type CategoryRow = {
  slug: string;
  name: string;
  description: string | null;
  datasetCount: number;
  children: { slug: string; name: string }[];
};

export function category(c: CategoryRow) {
  return {
    slug: c.slug,
    name: c.name,
    description: c.description,
    datasetCount: c.datasetCount,
    subcategories: c.children.map((s) => ({ slug: s.slug, name: s.name })),
    url: absoluteUrl(`/categories/${c.slug}`),
    links: { datasets: apiUrl("/datasets", { category: c.slug }) },
  };
}

type SourceRow = {
  slug: string;
  name: string;
  acronym: string | null;
  description: string | null;
  institutionType: string;
  datasetCount: number;
  publicationCount: number;
};

export function sourceSummary(s: SourceRow) {
  return {
    slug: s.slug,
    name: s.name,
    acronym: s.acronym,
    description: s.description,
    institutionType: s.institutionType,
    datasetCount: s.datasetCount,
    publicationCount: s.publicationCount,
    url: absoluteUrl(`/sources/${s.slug}`),
    apiUrl: apiUrl(`/sources/${s.slug}`),
  };
}

type SourceDetail = NonNullable<Awaited<ReturnType<typeof import("@/server/modules/catalogue/queries").getSourceBySlug>>>;

export function sourceDetail(s: SourceDetail) {
  return {
    slug: s.slug,
    name: s.name,
    acronym: s.acronym,
    description: s.description,
    institutionType: s.institutionType,
    website: s.website,
    // The institution's published contact details, as shown on its SLOD page.
    contact: { email: s.contactEmail, phone: s.contactPhone, address: s.address },
    lastReviewedAt: iso(s.lastReviewedAt),
    categories: s.categories.map((c) => ({ slug: c.slug, name: c.name })),
    publications: s.publications.map((p) => ({
      title: p.title,
      url: p.url,
      type: p.publicationType,
      year: p.publicationYear,
      date: day(p.publicationDate),
      documentFormat: p.documentFormat,
      temporalCoverage: { start: day(p.temporalStart), end: day(p.temporalEnd) },
    })),
    url: absoluteUrl(`/sources/${s.slug}`),
    links: { datasets: apiUrl("/datasets", { source: s.slug }) },
  };
}

type ContributorRow = {
  username: string;
  displayName: string;
  bio: string | null;
  affiliationText: string | null;
  affiliationVerifiedAt: Date | null;
  datasetCount: number;
};

export function contributor(c: ContributorRow) {
  return {
    username: c.username,
    displayName: c.displayName,
    bio: c.bio,
    // Affiliations are self-reported unless an editor has verified them.
    affiliation: c.affiliationText ? { name: c.affiliationText, verified: c.affiliationVerifiedAt !== null } : null,
    datasetCount: c.datasetCount,
    url: absoluteUrl(`/contributors/${c.username}`),
    links: { datasets: apiUrl("/datasets", { contributor: c.username }) },
  };
}
