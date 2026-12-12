import "server-only";
import { API_BASE } from "./http";
import { absoluteUrl } from "@/lib/site";
import { reportSummary } from "@/lib/file-report";
import { db } from "@/server/db";
import { publicSourceWhere } from "@/server/modules/catalogue/published";
import { summarizeRetrieved } from "@/server/modules/contributions/editor-values";
import { submissionTitle, type OwnSubmission } from "@/server/modules/contributions/service";
import { errorMessage } from "./service-errors";

/**
 * Owner-only views of a submission, kept apart from the public `dto.ts`.
 *
 * Rule: a field is here only if the contributor already sees it in the web UI.
 * Never included: storage keys, the image key, the submitter id, suggested
 * source or publication ids, the inspected URL, or any reviewer note other than
 * the decision note the contributor is shown.
 */

const apiUrl = (path: string) => absoluteUrl(`${API_BASE}${path}`);
const iso = (d: Date | null) => (d ? d.toISOString() : null);

type FileRow = OwnSubmission["files"][number];

export function fileDto(file: FileRow) {
  const { rows, columns } = reportSummary(file.report);
  return {
    id: file.id,
    name: file.originalName,
    // Prisma returns a BigInt, which JSON cannot carry. Uploads are capped at 100 MiB, so a number is exact.
    byteSize: Number(file.byteSize),
    status: file.status,
    rejectionReason: file.rejectionReason,
    rejectionMessage: file.rejectionReason ? errorMessage(file.rejectionReason) : null,
    detectedMimeType: file.detectedMimeType,
    rows,
    columns,
  };
}

type Meta = Record<string, unknown>;

/** Ids in the stored proposal, back to the slugs the API speaks. */
async function slugsFor(meta: Meta) {
  const sources = Array.isArray(meta.sources) ? (meta.sources as Meta[]) : [];
  const categoryIds = [meta.categoryId, meta.subcategoryId].filter((v): v is string => typeof v === "string");
  const sourceIds = [meta.existingSourceId, ...sources.map((s) => s.sourceId)].filter((v): v is string => typeof v === "string");
  const [categories, publicSources] = await Promise.all([
    categoryIds.length ? db.category.findMany({ where: { id: { in: categoryIds } }, select: { id: true, slug: true } }) : [],
    sourceIds.length
      ? db.source.findMany({ where: { id: { in: sourceIds }, ...publicSourceWhere }, select: { id: true, slug: true } })
      : [],
  ]);
  return {
    category: new Map(categories.map((c) => [c.id, c.slug])),
    source: new Map(publicSources.map((s) => [s.id, s.slug])),
  };
}

export async function metadataDto(stored: unknown): Promise<Meta> {
  const meta = stored && typeof stored === "object" && !Array.isArray(stored) ? (stored as Meta) : {};
  const { categoryId, subcategoryId, existingSourceId, sources, ...rest } = meta;
  const slugs = await slugsFor(meta);
  const out: Meta = { ...rest };
  const category = typeof categoryId === "string" ? slugs.category.get(categoryId) : undefined;
  const subcategory = typeof subcategoryId === "string" ? slugs.category.get(subcategoryId) : undefined;
  const existing = typeof existingSourceId === "string" ? slugs.source.get(existingSourceId) : undefined;
  if (category) out.category = category;
  if (subcategory) out.subcategory = subcategory;
  if (existing) out.existingSource = existing;
  if (Array.isArray(sources)) {
    out.sources = (sources as Meta[]).map(({ sourceId, ...row }) => {
      const slug = typeof sourceId === "string" ? slugs.source.get(sourceId) : undefined;
      return slug ? { ...row, source: slug } : row;
    });
  }
  return out;
}

export async function submissionDto(s: OwnSubmission) {
  const retrieved = s.inspectionStatus === "SUCCEEDED" ? summarizeRetrieved(s.retrievedMetadata) : null;
  return {
    id: s.id,
    type: s.type,
    kind: s.kind,
    status: s.status,
    title: submissionTitle(s),
    dataset: s.dataset ? { slug: s.dataset.slug, title: s.dataset.title, url: absoluteUrl(`/datasets/${s.dataset.slug}`) } : null,
    metadata: await metadataDto(s.proposedMetadata),
    repository: s.repositoryUrl
      ? {
          url: s.repositoryUrl,
          provider: s.detectedProvider,
          inspection: {
            status: s.inspectionStatus,
            error: s.inspectionError,
            message: s.inspectionError ? errorMessage(s.inspectionError) : null,
            inspectedAt: iso(s.inspectedAt),
          },
          retrieved,
        }
      : null,
    files: s.files.map(fileDto),
    decisionNote: s.decisionNote,
    submittedAt: iso(s.submittedAt),
    decidedAt: iso(s.decidedAt),
    createdAt: s.createdAt.toISOString(),
    updatedAt: s.updatedAt.toISOString(),
    links: {
      self: apiUrl(`/submissions/${s.id}`),
      submit: apiUrl(`/submissions/${s.id}/submit`),
      dashboard: absoluteUrl(`/dashboard/submissions/${s.id}`),
    },
  };
}

type SummaryRow = {
  id: string;
  kind: string;
  type: OwnSubmission["type"];
  status: string;
  proposedMetadata: unknown;
  submittedAt: Date | null;
  updatedAt: Date;
  dataset: { slug: string; title: string } | null;
};

export function submissionSummaryDto(s: SummaryRow) {
  return {
    id: s.id,
    type: s.type,
    kind: s.kind,
    status: s.status,
    title: submissionTitle(s),
    dataset: s.dataset ? { slug: s.dataset.slug, title: s.dataset.title, url: absoluteUrl(`/datasets/${s.dataset.slug}`) } : null,
    submittedAt: iso(s.submittedAt),
    updatedAt: s.updatedAt.toISOString(),
    url: apiUrl(`/submissions/${s.id}`),
  };
}

export function uploadTicketDto(input: {
  submissionId: string;
  file: { id: string; originalName: string; byteSize: bigint };
  url: string;
  headers: Record<string, string>;
  expiresInSeconds: number;
  now?: Date;
}) {
  const now = input.now ?? new Date();
  return {
    file: { id: input.file.id, name: input.file.originalName, byteSize: Number(input.file.byteSize), status: "PENDING_UPLOAD" as const },
    upload: {
      method: "PUT" as const,
      url: input.url,
      headers: input.headers,
      expiresAt: new Date(now.getTime() + input.expiresInSeconds * 1000).toISOString(),
    },
    links: { complete: apiUrl(`/submissions/${input.submissionId}/files/${input.file.id}/complete`) },
  };
}
