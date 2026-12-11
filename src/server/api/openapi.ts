import "server-only";
import { siteUrl } from "@/lib/site";
import { HOSTING_PROVIDERS, MAX_PAGE, SORTS, VERIFICATION_LEVELS } from "@/server/modules/discovery/params";
import { API_BASE, DEFAULT_PAGE_SIZE } from "./http";
import { apiLimit } from "./rate-limit";
import type { datasetQueryShape } from "./params";

/**
 * OpenAPI 3.1 description of the public API, served at /api/v1/openapi.json
 * and rendered on the /developers page. Parameter descriptions are keyed by
 * the strict schema's own keys (a missing or extra one is a type error), and
 * a test checks that the paths here match the route files.
 */

type Param = { name: string; description: string; schema: Record<string, unknown>; required?: boolean };

const DATASET_PARAMS: Record<keyof typeof datasetQueryShape, Omit<Param, "name">> = {
  q: { description: "Search text. Supports quoted phrases, -exclusions and OR.", schema: { type: "string", maxLength: 200 } },
  category: { description: "Category slug.", schema: { type: "string" } },
  subcategory: { description: "Subcategory slug.", schema: { type: "string" } },
  source: { description: "Source institution slug.", schema: { type: "string" } },
  contributor: { description: "Contributor username.", schema: { type: "string" } },
  format: { description: "Distribution format, such as CSV or XLSX.", schema: { type: "string" } },
  license: { description: "Licence identifier, such as CC-BY-4.0.", schema: { type: "string" } },
  verification: { description: "Verification level.", schema: { type: "string", enum: [...VERIFICATION_LEVELS] } },
  host: { description: "Where the data is hosted.", schema: { type: "string", enum: [...HOSTING_PROVIDERS] } },
  publishedFrom: { description: "Published on or after this date.", schema: { type: "string", format: "date" } },
  publishedTo: { description: "Published on or before this date.", schema: { type: "string", format: "date" } },
  updatedFrom: { description: "Updated on or after this date.", schema: { type: "string", format: "date" } },
  updatedTo: { description: "Updated on or before this date.", schema: { type: "string", format: "date" } },
  geo: { description: "Geographic coverage, exactly as recorded.", schema: { type: "string", maxLength: 100 } },
  year: { description: "Temporal coverage includes this year.", schema: { type: "integer", minimum: 1800, maximum: 2200 } },
  sort: {
    description: "Order of results. Defaults to relevance with q, otherwise recent. Relevance needs q.",
    schema: { type: "string", enum: [...SORTS] },
  },
  page: { description: "Page number, from 1.", schema: { type: "integer", minimum: 1, maximum: MAX_PAGE, default: 1 } },
  pageSize: {
    description: "Results per page.",
    schema: { type: "integer", minimum: 1, maximum: 100, default: DEFAULT_PAGE_SIZE },
  },
};

const PAGE_PARAMS = ["page", "pageSize"] as const;

const param = (name: string, p: Omit<Param, "name">) => ({ name, in: "query", required: p.required ?? false, ...p });
const datasetParams = Object.entries(DATASET_PARAMS).map(([name, p]) => param(name, p));
const pageParams = PAGE_PARAMS.map((name) => param(name, DATASET_PARAMS[name]));
const slugParam = (description: string) => ({ name: "slug", in: "path", required: true, description, schema: { type: "string" } });

const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` });
const listOf = (item: string) => ({
  type: "object",
  required: ["data", "meta", "links"],
  properties: { data: { type: "array", items: ref(item) }, meta: ref("Meta"), links: ref("Links") },
});
const one = (item: string) => ({ type: "object", required: ["data"], properties: { data: ref(item) } });
const json = (schema: unknown) => ({ "application/json": { schema } });

const errors = {
  "400": { description: "A query parameter is unknown, repeated or invalid.", content: json(ref("Error")) },
  "429": { description: "Rate limit exceeded. See the Retry-After header.", content: json(ref("Error")) },
};
const notFound = { "404": { description: "No published record matches.", content: json(ref("Error")) } };

/** The endpoints, in documentation order. */
export const ENDPOINTS = [
  "/datasets",
  "/datasets/{slug}",
  "/datasets/{slug}/versions",
  "/search",
  "/categories",
  "/sources",
  "/sources/{slug}",
  "/contributors",
  "/collections",
  "/statistics",
] as const;

const nullableString = { type: ["string", "null"] };
const nullableDate = { type: ["string", "null"], format: "date" };
const nullableDateTime = { type: ["string", "null"], format: "date-time" };

type Schema = Record<string, unknown>;
const str = { type: "string" };
const int = { type: "integer" };
const url = { type: "string", format: "uri" };
const dateTime = { type: "string", format: "date-time" };
const arrayOf = (items: Schema) => ({ type: "array", items });

/** An object whose properties are all present in every response (values may be null). */
function obj(properties: Record<string, Schema>, extra: Schema = {}): Schema {
  return { type: "object", properties, required: Object.keys(properties), additionalProperties: false, ...extra };
}
function nullableObj(properties: Record<string, Schema>, extra: Schema = {}): Schema {
  return { ...obj(properties, extra), type: ["object", "null"] };
}

const slugName = obj({ slug: str, name: str });
const runCounts = obj({ checks: int, passed: int, warnings: int, failed: int, skipped: int, errors: int });

/**
 * Response schemas. They describe every field the serializers in dto.ts emit,
 * and nothing more; the API integration test checks real responses against them.
 */
const SCHEMAS: Record<string, Schema> = {
  Error: obj({
    error: {
      type: "object",
      required: ["code", "message"],
      additionalProperties: false,
      properties: {
        code: {
          type: "string",
          enum: ["invalid_parameter", "not_found", "method_not_allowed", "rate_limited", "not_implemented", "internal_error"],
        },
        message: str,
        details: arrayOf(obj({ parameter: str, message: str })),
      },
    },
  }),
  Meta: obj({ page: int, pageSize: int, total: int, pageCount: int }),
  Links: obj({ self: url, next: nullableString, prev: nullableString }),
  ContributorRef: obj(
    { displayName: str, username: nullableString, url: nullableString },
    { description: "A contributor without a public profile is credited by name only: username and url are null." },
  ),
  DatasetSummary: obj({
    slug: str,
    title: str,
    summary: str,
    verificationLevel: { type: "string", enum: [...VERIFICATION_LEVELS] },
    publishedAt: nullableDateTime,
    updatedAt: dateTime,
    category: slugName,
    contributor: ref("ContributorRef"),
    source: nullableObj({ slug: str, name: str, acronym: nullableString }, { description: "The primary source institution." }),
    formats: arrayOf(str),
    url: { ...url, description: "The dataset's page on SLOD." },
    apiUrl: url,
  }),
  Dataset: obj(
    {
      slug: str,
      title: str,
      summary: str,
      description: str,
      useCases: nullableString,
      language: str,
      keywords: arrayOf(str),
      tags: arrayOf(slugName),
      category: slugName,
      subcategory: nullableObj({ slug: str, name: str }),
      verificationLevel: { type: "string", enum: [...VERIFICATION_LEVELS] },
      version: str,
      publishedAt: nullableDateTime,
      updatedAt: dateTime,
      issued: nullableDate,
      sourceModified: nullableDate,
      creator: nullableString,
      publisher: nullableString,
      contributor: ref("ContributorRef"),
      temporalCoverage: obj({ start: nullableDate, end: nullableDate, note: nullableString }),
      geographicCoverage: nullableString,
      spatialGranularity: nullableString,
      license: obj(
        { id: nullableString, name: nullableString, url: nullableString, attribution: nullableString, redistributionNotes: nullableString },
        { description: "A null id means no licence was recorded. None is assumed." },
      ),
      methodology: obj({
        extraction: nullableString,
        transformation: nullableString,
        cleaning: nullableString,
        assumptions: nullableString,
        limitations: nullableString,
        knownIssues: nullableString,
      }),
      dataDictionary: arrayOf(
        obj({
          name: str,
          type: str,
          description: nullableString,
          units: nullableString,
          allowedValues: { type: ["array", "string", "null"] },
        }),
      ),
      repository: nullableObj({ provider: { type: "string", enum: [...HOSTING_PROVIDERS] }, url, externalId: nullableString }),
      distributions: arrayOf(
        obj({
          title: str,
          description: nullableString,
          kind: str,
          format: nullableString,
          mediaType: nullableString,
          hostingProvider: nullableString,
          accessUrl: nullableString,
          downloadUrl: nullableString,
          byteSize: { type: ["integer", "null"] },
          availability: obj({ status: str, lastCheckedAt: nullableDateTime }),
        }),
      ),
      // Other places the same dataset is published, such as Kaggle or Zenodo.
      alsoPublishedOn: arrayOf(obj({ url, provider: { type: "string", enum: [...HOSTING_PROVIDERS] }, label: nullableString })),
      sources: arrayOf(
        obj({
          role: str,
          pageReference: nullableString,
          tableReference: nullableString,
          notes: nullableString,
          source: obj({ slug: str, name: str, acronym: nullableString, url, apiUrl: url }),
          publication: nullableObj({
            title: str,
            url,
            year: { type: ["integer", "null"] },
            type: str,
            documentFormat: nullableString,
          }),
        }),
      ),
      quality: obj({
        latestValidation: nullableObj({
          finishedAt: nullableDateTime,
          datasetVersion: nullableString,
          validatorVersion: str,
          summary: runCounts,
        }),
        repositoryCheck: nullableObj({ status: str, checkedAt: dateTime, lastAvailableAt: nullableDateTime }),
      }),
      url,
      links: obj({ versions: url }),
    },
    {
      description: "Field names follow W3C DCAT where one fits (issued, publisher, temporal and spatial coverage, licence, distributions).",
    },
  ),
  Version: obj({ version: str, releaseNotes: nullableString, publishedAt: nullableDateTime }),
  Category: obj({
    slug: str,
    name: str,
    description: nullableString,
    datasetCount: int,
    subcategories: arrayOf(slugName),
    url,
    links: obj({ datasets: url }),
  }),
  SourceSummary: obj({
    slug: str,
    name: str,
    acronym: nullableString,
    description: nullableString,
    institutionType: str,
    datasetCount: int,
    publicationCount: int,
    url,
    apiUrl: url,
  }),
  Source: obj({
    slug: str,
    name: str,
    acronym: nullableString,
    description: nullableString,
    institutionType: str,
    website: nullableString,
    contact: obj(
      { email: nullableString, phone: nullableString, address: nullableString },
      { description: "The institution's published contact details." },
    ),
    lastReviewedAt: nullableDateTime,
    categories: arrayOf(slugName),
    publications: arrayOf(
      obj({
        title: str,
        url,
        type: str,
        year: { type: ["integer", "null"] },
        date: nullableDate,
        documentFormat: nullableString,
        temporalCoverage: obj({ start: nullableDate, end: nullableDate }),
      }),
    ),
    url,
    links: obj({ datasets: url }),
  }),
  Contributor: obj({
    username: str,
    displayName: str,
    bio: nullableString,
    affiliation: nullableObj({ name: str, verified: { type: "boolean" } }, { description: "Self-reported unless verified is true." }),
    datasetCount: int,
    url,
    links: obj({ datasets: url }),
  }),
  Statistics: obj({
    datasets: int,
    contributors: int,
    sources: int,
    publications: int,
    categories: int,
    datasetsByVerificationLevel: obj(Object.fromEntries(VERIFICATION_LEVELS.map((l) => [l, int]))),
    datasetsByCategory: arrayOf(obj({ slug: str, name: str, datasets: int })),
  }),
  ApiIndex: obj({ name: str, version: str, documentation: url, openapi: url, endpoints: arrayOf(url) }),
};

export function openApiDocument() {
  const paths: Record<(typeof ENDPOINTS)[number], unknown> = {
    "/datasets": {
      get: {
        operationId: "listDatasets",
        summary: "List published datasets",
        description: "Filters, sorting and pagination match the catalogue's /datasets page.",
        parameters: datasetParams,
        responses: { "200": { description: "A page of datasets.", content: json(listOf("DatasetSummary")) }, ...errors },
      },
    },
    "/datasets/{slug}": {
      get: {
        operationId: "getDataset",
        summary: "Dataset details",
        description: "Metadata, provenance, licence, distributions and the latest quality results.",
        parameters: [slugParam("Dataset slug.")],
        responses: { "200": { description: "The dataset.", content: json(one("Dataset")) }, ...notFound, ...errors },
      },
    },
    "/datasets/{slug}/versions": {
      get: {
        operationId: "listDatasetVersions",
        summary: "Dataset versions",
        description: "Release history, newest first.",
        parameters: [slugParam("Dataset slug.")],
        responses: {
          "200": {
            description: "The versions.",
            content: json({ type: "object", required: ["data"], properties: { data: { type: "array", items: ref("Version") } } }),
          },
          ...notFound,
          ...errors,
        },
      },
    },
    "/search": {
      get: {
        operationId: "search",
        summary: "Search datasets",
        description: "Ranked full-text search. q is required; the dataset filters also apply.",
        parameters: datasetParams.map((p) => (p.name === "q" ? { ...p, required: true } : p)),
        responses: { "200": { description: "A page of matching datasets.", content: json(listOf("DatasetSummary")) }, ...errors },
      },
    },
    "/categories": {
      get: {
        operationId: "listCategories",
        summary: "Categories",
        description: "Top-level categories with their subcategories and published dataset counts.",
        responses: {
          "200": {
            description: "The categories.",
            content: json({ type: "object", required: ["data"], properties: { data: { type: "array", items: ref("Category") } } }),
          },
          ...errors,
        },
      },
    },
    "/sources": {
      get: {
        operationId: "listSources",
        summary: "Source institutions",
        description: "Institutions whose publications datasets are drawn from, by name.",
        parameters: pageParams,
        responses: { "200": { description: "A page of sources.", content: json(listOf("SourceSummary")) }, ...errors },
      },
    },
    "/sources/{slug}": {
      get: {
        operationId: "getSource",
        summary: "Source details",
        description: "A source institution with its public publications.",
        parameters: [slugParam("Source slug.")],
        responses: { "200": { description: "The source.", content: json(one("Source")) }, ...notFound, ...errors },
      },
    },
    "/contributors": {
      get: {
        operationId: "listContributors",
        summary: "Contributors",
        description: "Public contributor profiles with at least one published dataset.",
        parameters: pageParams,
        responses: { "200": { description: "A page of contributors.", content: json(listOf("Contributor")) }, ...errors },
      },
    },
    "/collections": {
      get: {
        operationId: "listCollections",
        summary: "Collections (not available yet)",
        description: "Curated collections are planned for a later release. Until then this path answers 501.",
        responses: { "501": { description: "Not available yet.", content: json(ref("Error")) } },
      },
    },
    "/statistics": {
      get: {
        operationId: "getStatistics",
        summary: "Catalogue statistics",
        description: "Live counts over published records.",
        responses: { "200": { description: "The statistics.", content: json(one("Statistics")) }, ...errors },
      },
    },
  };

  return {
    openapi: "3.1.0",
    info: {
      title: "SLOD public API",
      version: "1.0.0",
      description: [
        "Read-only access to the published records of the Sri Lanka Open Data Directory, an independent catalogue that is not affiliated with the Government of Sri Lanka.",
        "Only published catalogue data is available. Datasets themselves are hosted elsewhere: follow each distribution's URLs and check its licence before reuse.",
        `Requests are limited to ${apiLimit()} per minute per client. Every response carries RateLimit-Limit, RateLimit-Remaining and RateLimit-Reset headers.`,
        "Errors use one shape: { error: { code, message, details? } }.",
      ].join("\n\n"),
    },
    servers: [{ url: `${siteUrl()}${API_BASE}` }],
    paths,
    components: { schemas: SCHEMAS },
  };
}
