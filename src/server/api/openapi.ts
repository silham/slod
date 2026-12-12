import "server-only";
import { z } from "zod";
import { siteUrl } from "@/lib/site";
import { FileStatus, InspectionStatus, SubmissionKind, SubmissionStatus, SubmissionType } from "@/generated/prisma/enums";
import { HOSTING_PROVIDERS, MAX_PAGE, SORTS, VERIFICATION_LEVELS } from "@/server/modules/discovery/params";
import { API_BASE, DEFAULT_PAGE_SIZE } from "./http";
import { ERROR_CODES } from "./envelope";
import { apiLimit, apiWriteLimit } from "./rate-limit";
import type { datasetQueryShape } from "./params";
import {
  createBodySchema,
  datasetMetadataSchema,
  patchBodySchema,
  repositoryBodySchema,
  suggestionMetadataSchema,
  uploadBodySchema,
} from "./submission-schemas";

/**
 * OpenAPI 3.1 description of the API (the public catalogue, read-only and
 * anonymous, and the submission endpoints, which need a personal access token), served at /api/v1/openapi.json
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

/** Responses every submission endpoint can give. */
const authErrors = {
  "401": { description: "The token is missing, malformed, unknown, revoked or expired.", content: json(ref("Error")) },
  "403": { description: "The account is suspended, or its email address is not verified (writes only).", content: json(ref("Error")) },
  "429": { description: "Rate limit exceeded. See the Retry-After header.", content: json(ref("Error")) },
};
const bodyErrors = {
  "400": { description: "The body is not valid JSON.", content: json(ref("Error")) },
  "413": { description: "The body is too large.", content: json(ref("Error")) },
  "415": { description: "The body is not sent as application/json.", content: json(ref("Error")) },
  "422": { description: "Some fields are not valid. details names each one.", content: json(ref("ValidationError")) },
};
const submissionNotFound = { "404": { description: "No submission of yours matches this path.", content: json(ref("Error")) } };
const conflict = { "409": { description: "The submission can no longer be changed.", content: json(ref("Error")) } };
const jsonBody = (schema: string) => ({ required: true, content: json(ref(schema)) });
const submissionId = { name: "id", in: "path", required: true, description: "Submission id.", schema: { type: "string", format: "uuid" } };
const fileId = {
  name: "fileId",
  in: "path",
  required: true,
  description: "File id, from the upload ticket.",
  schema: { type: "string", format: "uuid" },
};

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
  "/submissions",
  "/submissions/{id}",
  "/submissions/{id}/repository",
  "/submissions/{id}/files",
  "/submissions/{id}/files/{fileId}",
  "/submissions/{id}/files/{fileId}/complete",
  "/submissions/{id}/submit",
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
        code: { type: "string", enum: [...ERROR_CODES] },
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

  // ── Submissions (token required) ──────────────────────────────────────────
  ValidationError: obj({
    error: obj({
      code: { type: "string", enum: ["validation_failed"] },
      message: str,
      details: arrayOf(
        obj(
          { field: nullableString, code: str, message: str },
          { description: "field is a dotted path relative to metadata, such as sources.0.source. Null means the request as a whole." },
        ),
      ),
    }),
  }),
  SubmissionFile: obj({
    id: str,
    name: str,
    byteSize: int,
    status: { type: "string", enum: Object.values(FileStatus) },
    rejectionReason: nullableString,
    rejectionMessage: nullableString,
    detectedMimeType: nullableString,
    rows: { type: ["integer", "null"] },
    columns: { type: ["integer", "null"] },
  }),
  SubmissionSummary: obj({
    id: str,
    type: { type: "string", enum: Object.values(SubmissionType) },
    kind: { type: "string", enum: Object.values(SubmissionKind) },
    status: { type: "string", enum: Object.values(SubmissionStatus) },
    title: nullableString,
    dataset: nullableObj({ slug: str, title: str, url }),
    submittedAt: nullableDateTime,
    updatedAt: dateTime,
    url,
  }),
  Submission: obj(
    {
      id: str,
      type: { type: "string", enum: Object.values(SubmissionType) },
      kind: { type: "string", enum: Object.values(SubmissionKind) },
      status: { type: "string", enum: Object.values(SubmissionStatus) },
      title: nullableString,
      dataset: nullableObj({ slug: str, title: str, url }, { description: "The published dataset an UPDATE submission changes." }),
      metadata: { type: "object", description: "The proposal so far, in the shape PATCH accepts: slugs, not ids." },
      repository: nullableObj({
        url,
        provider: nullableString,
        inspection: obj({
          status: { type: ["string", "null"], enum: [...Object.values(InspectionStatus), null] },
          error: nullableString,
          message: nullableString,
          inspectedAt: nullableDateTime,
        }),
        retrieved: nullableObj(
          {
            provider: nullableString,
            title: nullableString,
            description: nullableString,
            licenseHint: nullableString,
            licenseSuggestion: nullableObj({ id: str, name: str }),
            publicationDate: nullableString,
            keywords: arrayOf(str),
            fileCount: int,
            warnings: arrayOf(str),
          },
          { description: "What the repository's own metadata says, once the check has succeeded." },
        ),
      }),
      files: arrayOf(ref("SubmissionFile")),
      decisionNote: nullableString,
      submittedAt: nullableDateTime,
      decidedAt: nullableDateTime,
      createdAt: dateTime,
      updatedAt: dateTime,
      links: obj({ self: url, submit: url, dashboard: url }),
    },
    { description: "A submission of yours. Only you (and reviewers) can see it." },
  ),
  UploadTicket: obj({
    file: obj({ id: str, name: str, byteSize: int, status: { type: "string", enum: ["PENDING_UPLOAD"] } }),
    upload: obj(
      {
        method: { type: "string", enum: ["PUT"] },
        url,
        headers: { type: "object", additionalProperties: { type: "string" } },
        expiresAt: dateTime,
      },
      { description: "PUT exactly byteSize bytes to url with these headers. The size is part of the signature." },
    ),
    links: obj({ complete: url }),
  }),
  ...requestSchemas(),
};

/** JSON Schema for a request body, from the same zod schema the server validates it with. */
function bodySchema(schema: z.ZodType): Schema {
  const generated = z.toJSONSchema(schema, { io: "input", unrepresentable: "any", reused: "inline" }) as Schema;
  delete generated.$schema;
  return generated;
}

function requestSchemas(): Record<string, Schema> {
  return {
    DatasetMetadata: {
      ...bodySchema(datasetMetadataSchema),
      description:
        "Fields of a dataset proposal. Every field is optional in a draft and may be null, which removes it. category, subcategory and sources[].source are slugs from /categories and /sources.",
    },
    SuggestionMetadata: {
      ...bodySchema(suggestionMetadataSchema),
      description: "Fields of a government-source suggestion. existingSource is a source slug from /sources.",
    },
    SubmissionCreate: {
      ...bodySchema(createBodySchema),
      description:
        "Give type to start a new submission, or dataset (the slug of one of your published datasets) to propose an update to it. metadata follows DatasetMetadata, or SuggestionMetadata for GOVERNMENT_SOURCE.",
    },
    SubmissionPatch: {
      ...bodySchema(patchBodySchema),
      description: "A partial update: keys you send replace those in the draft, null removes a key, and arrays are replaced whole.",
    },
    RepositoryInput: bodySchema(repositoryBodySchema),
    UploadRequest: bodySchema(uploadBodySchema),
  };
}

export function openApiDocument() {
  const paths: Record<(typeof ENDPOINTS)[number], Record<string, Record<string, unknown>>> = {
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
    "/submissions": {
      get: {
        operationId: "listSubmissions",
        summary: "Your submissions",
        description: "Every submission of yours, most recently changed first.",
        parameters: pageParams,
        responses: {
          "200": { description: "A page of your submissions.", content: json(listOf("SubmissionSummary")) },
          ...authErrors,
          "400": errors["400"],
        },
      },
      post: {
        operationId: "createSubmission",
        summary: "Start a submission",
        description:
          "Start a new submission with type, or an update to one of your published datasets with dataset. metadata is optional and is validated before anything is created. Starting an update while one is open returns the open one (200).",
        requestBody: jsonBody("SubmissionCreate"),
        responses: {
          "201": { description: "The new draft. Location points at it.", content: json(one("Submission")) },
          "200": { description: "An update to this dataset was already open; here it is.", content: json(one("Submission")) },
          ...authErrors,
          ...bodyErrors,
          "404": { description: "No published dataset of yours has this slug.", content: json(ref("Error")) },
        },
      },
    },
    "/submissions/{id}": {
      get: {
        operationId: "getSubmission",
        summary: "A submission",
        description: "Its draft, repository check, files and the reviewer's decision note. Poll this for status.",
        parameters: [submissionId],
        responses: { "200": { description: "The submission.", content: json(one("Submission")) }, ...submissionNotFound, ...authErrors },
      },
      patch: {
        operationId: "updateSubmission",
        summary: "Edit a draft",
        description:
          "Merge metadata into the draft. Allowed while the submission is a draft or needs changes. Fields are checked as you save, so an incomplete draft is fine; completeness is checked on submit.",
        parameters: [submissionId],
        requestBody: jsonBody("SubmissionPatch"),
        responses: {
          "200": { description: "The updated submission.", content: json(one("Submission")) },
          ...submissionNotFound,
          ...conflict,
          ...authErrors,
          ...bodyErrors,
        },
      },
      delete: {
        operationId: "deleteSubmission",
        summary: "Delete a draft",
        description: "Only a draft that has never been submitted.",
        parameters: [submissionId],
        responses: { "204": { description: "Deleted." }, ...submissionNotFound, ...conflict, ...authErrors },
      },
    },
    "/submissions/{id}/repository": {
      put: {
        operationId: "setSubmissionRepository",
        summary: "Set the repository",
        description:
          "For an EXTERNAL_REPOSITORY submission. The address is checked in the background; poll the submission for repository.inspection.status.",
        parameters: [submissionId],
        requestBody: jsonBody("RepositoryInput"),
        responses: {
          "202": { description: "Accepted. The check is pending.", content: json(one("Submission")) },
          ...submissionNotFound,
          ...conflict,
          ...authErrors,
          ...bodyErrors,
        },
      },
    },
    "/submissions/{id}/files": {
      post: {
        operationId: "requestSubmissionUpload",
        summary: "Ask to upload a file",
        description:
          "For a DIRECT_UPLOAD submission. Returns a presigned URL: PUT exactly byteSize bytes to it, then call the complete endpoint.",
        parameters: [submissionId],
        requestBody: jsonBody("UploadRequest"),
        responses: {
          "201": { description: "An upload ticket.", content: json(one("UploadTicket")) },
          ...submissionNotFound,
          ...conflict,
          ...authErrors,
          ...bodyErrors,
          "503": { description: "File uploads are not available.", content: json(ref("Error")) },
        },
      },
    },
    "/submissions/{id}/files/{fileId}": {
      delete: {
        operationId: "deleteSubmissionFile",
        summary: "Remove a file",
        parameters: [submissionId, fileId],
        responses: { "204": { description: "Removed." }, ...submissionNotFound, ...conflict, ...authErrors },
      },
    },
    "/submissions/{id}/files/{fileId}/complete": {
      post: {
        operationId: "completeSubmissionUpload",
        summary: "Finish an upload",
        description:
          "Call after the PUT. The file is checked and scanned in the background; poll the submission for files[].status to reach ACCEPTED or REJECTED.",
        parameters: [submissionId, fileId],
        responses: {
          "202": { description: "Accepted. The file is quarantined until its checks pass.", content: json(one("SubmissionFile")) },
          ...submissionNotFound,
          ...conflict,
          ...authErrors,
          "422": {
            description: "The upload is missing or its size differs from what was declared.",
            content: json(ref("ValidationError")),
          },
        },
      },
    },
    "/submissions/{id}/submit": {
      post: {
        operationId: "submitSubmission",
        summary: "Send for review",
        description: "Checks the draft is complete, then sends it to a reviewer. Nothing is published until a person approves it.",
        parameters: [submissionId],
        responses: {
          "200": { description: "The submission, now in review.", content: json(one("Submission")) },
          ...submissionNotFound,
          ...conflict,
          ...authErrors,
          "422": { description: "The draft is not complete. details names what is missing.", content: json(ref("ValidationError")) },
        },
      },
    },
  };

  // Tag every operation, and mark the submission endpoints as needing a token.
  for (const [path, item] of Object.entries(paths)) {
    const secured = path.startsWith("/submissions");
    for (const operation of Object.values(item)) {
      operation.tags = [secured ? "Submissions" : "Catalogue"];
      if (secured) operation.security = [{ personalAccessToken: [] }];
    }
  }

  return {
    openapi: "3.1.0",
    info: {
      title: "SLOD public API",
      version: "1.0.0",
      description: [
        "Access to the Sri Lanka Open Data Directory, an independent catalogue that is not affiliated with the Government of Sri Lanka. Reading the published catalogue is anonymous and read-only. Submitting datasets needs a personal access token.",
        "Only published catalogue data is available. Datasets themselves are hosted elsewhere: follow each distribution's URLs and check its licence before reuse.",
        `Requests are limited to ${apiLimit()} per minute per client. Every response carries RateLimit-Limit, RateLimit-Remaining and RateLimit-Reset headers.`,
        `Submission endpoints need a personal access token (Authorization: Bearer slod_pat_…), created in your dashboard, and allow ${apiWriteLimit()} write requests per minute per token. They send no CORS headers: call them from scripts and servers, not from web pages. Everything you submit is reviewed by a person before it is published.`,
        "Errors use one shape: { error: { code, message, details? } }.",
      ].join("\n\n"),
    },
    tags: [
      { name: "Catalogue", description: "Published records. Anonymous and read-only." },
      { name: "Submissions", description: "Propose datasets and updates. Needs a personal access token." },
    ],
    servers: [{ url: `${siteUrl()}${API_BASE}` }],
    paths,
    components: {
      schemas: SCHEMAS,
      securitySchemes: {
        personalAccessToken: {
          type: "http",
          scheme: "bearer",
          bearerFormat: "slod_pat_…",
          description: "A personal access token from your dashboard (API tokens). Keep it secret; revoke it if it leaks.",
        },
      },
    },
  };
}
