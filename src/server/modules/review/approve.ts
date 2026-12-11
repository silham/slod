import "server-only";
import { randomUUID } from "node:crypto";
import { Prisma } from "@/generated/prisma/client";
import type { HostingProvider, VerificationLevel } from "@/generated/prisma/enums";
import type { Tx } from "@/server/db";
import { guessProviderOf } from "@/lib/hosting";
import { siteUrl } from "@/lib/site";
import { recordAudit } from "@/server/lib/audit";
import { queueValidationRun } from "@/server/modules/administration/quality";
import { samplePreviewSchema, type SamplePreview } from "@/server/modules/catalogue/json-fields";
import type { DatasetProposal, FieldErrors, SourceRef } from "@/server/modules/contributions/schemas";
import type { SourceResolution } from "./schemas";
import { uniqueDatasetSlug, uniqueSourceSlug } from "./slug";

/**
 * Turning an approved submission into catalogue records. Every function here
 * runs inside the caller's transaction, so the dataset, its version, its
 * verification record and the audit rows commit together or not at all.
 */

export class ApprovalError extends Error {
  constructor(public readonly errors: FieldErrors) {
    super("Approval failed");
    this.name = "ApprovalError";
  }
}

// ── Sources ──────────────────────────────────────────────────────────────────

export type ResolvedSource = {
  sourceId: string;
  publicationId: string | null;
  pageReference: string | null;
  tableReference: string | null;
  notes: string | null;
};

export function hasSourceContent(ref: SourceRef): boolean {
  return Boolean(ref.sourceId || ref.name || ref.url || ref.publicationUrl || ref.publicationTitle);
}

/**
 * What a reviewer must decide for each source reference before approval:
 * which institution a free-text name refers to, and the type of any
 * publication that is not already recorded.
 */
export type ResolutionNeed = { index: number; needsSource: boolean; needsPublicationType: boolean; ref: SourceRef };

export async function resolutionNeeds(tx: Tx, refs: SourceRef[]): Promise<ResolutionNeed[]> {
  const needs: ResolutionNeed[] = [];
  for (const [index, ref] of refs.entries()) {
    if (!hasSourceContent(ref)) continue;
    const needsSource = !ref.sourceId;
    let needsPublicationType = false;
    if (ref.publicationUrl) {
      const known = ref.sourceId
        ? await tx.publication.findFirst({ where: { sourceId: ref.sourceId, url: ref.publicationUrl }, select: { id: true } })
        : null;
      needsPublicationType = !known;
    }
    needs.push({ index, needsSource, needsPublicationType, ref });
  }
  return needs;
}

/**
 * Resolve every source reference to records, creating what the reviewer asked
 * for. Sources linked or created here are public: approving the dataset is the
 * review of its provenance (§8.4 item 4).
 */
export async function resolveSources(tx: Tx, refs: SourceRef[], resolutions: SourceResolution[]): Promise<ResolvedSource[]> {
  const errors: FieldErrors = {};
  const out: ResolvedSource[] = [];
  const byIndex = new Map(resolutions.map((r) => [r.index, r]));

  for (const [index, ref] of refs.entries()) {
    if (!hasSourceContent(ref)) continue;
    const resolution = byIndex.get(index);
    let sourceId = ref.sourceId ?? resolution?.sourceId ?? null;

    if (sourceId) {
      const source = await tx.source.findUnique({ where: { id: sourceId }, select: { id: true, isPublic: true } });
      if (!source) {
        errors[`sources.${index}.sourceId`] = "invalid";
        continue;
      }
      if (!source.isPublic) {
        // A link to a private source would hide the dataset's provenance.
        errors[`sources.${index}.sourceId`] = "sourceNotPublic";
        continue;
      }
    } else if (resolution?.newSource) {
      const n = resolution.newSource;
      const created = await tx.source.create({
        data: {
          slug: await uniqueSourceSlug(tx, n.name, n.acronym),
          name: n.name,
          acronym: n.acronym || null,
          website: n.website || null,
          institutionType: n.institutionType,
          discoveryStatus: "APPROVED",
          isPublic: true,
          lastReviewedAt: new Date(),
        },
        select: { id: true },
      });
      sourceId = created.id;
    } else {
      errors[`sources.${index}.source`] = "sourceUnresolved";
      continue;
    }

    let publicationId: string | null = null;
    let notes: string | null = null;
    if (ref.publicationUrl) {
      const known = await tx.publication.findFirst({ where: { sourceId, url: ref.publicationUrl }, select: { id: true, isPublic: true } });
      if (known) {
        publicationId = known.id;
        if (!known.isPublic) {
          await tx.publication.update({ where: { id: known.id }, data: { isPublic: true, discoveryStatus: "APPROVED" } });
        }
      } else if (resolution?.publicationType) {
        const created = await tx.publication.create({
          data: {
            sourceId,
            title: ref.publicationTitle || ref.publicationUrl,
            url: ref.publicationUrl,
            publicationType: resolution.publicationType,
            discoveryStatus: "APPROVED",
            isPublic: true,
          },
          select: { id: true },
        });
        publicationId = created.id;
      } else {
        errors[`sources.${index}.publicationType`] = "required";
        continue;
      }
    } else if (ref.publicationTitle) {
      // A publication named without a link cannot be a publication record; keep the citation.
      notes = ref.publicationTitle;
    }
    // Two references to the same source and publication are one link.
    if (out.some((x) => x.sourceId === sourceId && x.publicationId === publicationId)) continue;
    out.push({
      sourceId,
      publicationId,
      pageReference: ref.pageReference ?? null,
      tableReference: ref.tableReference ?? null,
      notes,
    });
  }
  if (Object.keys(errors).length) throw new ApprovalError(errors);
  return out;
}

/**
 * Rows written in one statement share a default `createdAt`, so their order
 * would be arbitrary. The first source is shown first and named as publisher,
 * so keep the contributor's order.
 */
function inOrder<T>(rows: T[]) {
  const start = Date.now();
  return rows.map((row, i) => ({ ...row, createdAt: new Date(start + i) }));
}

// ── Dataset fields ───────────────────────────────────────────────────────────

const date = (v: string | undefined) => (v ? new Date(`${v}T00:00:00Z`) : null);

export function datasetFieldsFromProposal(p: DatasetProposal) {
  return {
    title: p.title,
    summary: p.summary,
    description: p.description,
    useCases: p.useCases ?? null,
    language: p.language,
    keywords: p.keywords,
    categoryId: p.categoryId,
    subcategoryId: p.subcategoryId ?? null,
    issuedDate: date(p.issuedDate),
    temporalStart: date(p.temporalStart),
    temporalEnd: date(p.temporalEnd),
    temporalCoverageNote: p.temporalCoverageNote ?? null,
    geographicCoverage: p.geographicCoverage ?? null,
    spatialGranularity: p.spatialGranularity ?? null,
    licenseId: p.licenseId,
    licenseName: p.licenseName ?? null,
    licenseUrl: p.licenseUrl ?? null,
    attributionText: p.attributionText ?? null,
    redistributionNotes: p.redistributionNotes ?? null,
    extractionMethod: p.extractionMethod ?? null,
    transformationProcess: p.transformationProcess ?? null,
    cleaningProcedures: p.cleaningProcedures ?? null,
    assumptions: p.assumptions ?? null,
    limitations: p.limitations ?? null,
    knownIssues: p.knownIssues ?? null,
    dataDictionary: p.dataDictionary.length ? (p.dataDictionary as Prisma.InputJsonValue) : Prisma.DbNull,
  };
}

// ── Files and distributions ──────────────────────────────────────────────────

type AcceptedFile = {
  id: string;
  originalName: string;
  storageKey: string;
  byteSize: bigint;
  detectedMimeType: string | null;
  checksumSha256: string | null;
  report: unknown;
};

/** The stored preview: a few rows of the first readable table among the accepted files. */
export function samplePreviewFromReports(reports: unknown[]): SamplePreview | null {
  for (const raw of reports) {
    const report = (raw ?? {}) as Record<string, unknown>;
    const tables = Array.isArray(report.entries) ? (report.entries as Record<string, unknown>[]) : [report];
    for (const t of tables) {
      const columns = Array.isArray(t.columns) ? (t.columns as { name?: unknown }[]).map((c) => String(c?.name ?? "")).slice(0, 50) : [];
      const rows = Array.isArray(t.sample)
        ? (t.sample as unknown[][]).slice(0, 20).map((r) => (Array.isArray(r) ? r.slice(0, columns.length) : []))
        : [];
      const parsed = samplePreviewSchema.safeParse({ columns, rows });
      if (parsed.success && parsed.data.rows.length) return parsed.data;
    }
  }
  return null;
}

function extensionOf(name: string): string | null {
  const m = /\.([A-Za-z0-9]{1,10})$/.exec(name.split("?")[0] ?? "");
  return m ? m[1]!.toLowerCase() : null;
}

/** Distributions for SLOD-hosted files: served through /api/out, which signs a short-lived download. */
export function uploadedDistributions(files: AcceptedFile[], startOrder = 0): Prisma.DatasetDistributionCreateManyDatasetInput[] {
  return files.map((f, i) => {
    const id = randomUUID();
    const link = `${siteUrl()}/api/out/distribution/${id}`;
    const ext = extensionOf(f.storageKey) ?? "bin";
    return {
      id,
      title: f.originalName,
      kind: "DATA",
      format: ext.toUpperCase(),
      mediaType: f.detectedMimeType,
      hostingProvider: "SLOD",
      accessUrl: link,
      downloadUrl: link,
      storageKey: f.storageKey,
      byteSize: f.byteSize,
      checksumSha256: f.checksumSha256,
      availabilityStatus: "AVAILABLE",
      lastKnownMetadata: (f.report ?? Prisma.DbNull) as Prisma.InputJsonValue,
      sortOrder: startOrder + i,
    };
  });
}

/**
 * Distributions for files the worker listed in the repository. Only from a
 * successful inspection of the URL being approved, and only files whose
 * format can be read from their name: nothing is guessed.
 */
export function repositoryDistributions(
  retrieved: unknown,
  repositoryUrl: string,
  provider: HostingProvider,
): Prisma.DatasetDistributionCreateManyDatasetInput[] {
  const files = ((retrieved ?? {}) as { files?: unknown }).files;
  if (!Array.isArray(files)) return [];
  const out: Prisma.DatasetDistributionCreateManyDatasetInput[] = [];
  for (const raw of files.slice(0, 50)) {
    const f = (raw ?? {}) as { name?: unknown; size?: unknown; url?: unknown };
    const name = typeof f.name === "string" ? f.name.slice(0, 300) : null;
    const ext = name ? extensionOf(name) : null;
    if (!name || !ext) continue;
    const url = typeof f.url === "string" && /^https:\/\//i.test(f.url) ? f.url : null;
    out.push({
      title: name,
      kind: "DATA",
      format: ext.toUpperCase(),
      hostingProvider: provider,
      accessUrl: repositoryUrl,
      downloadUrl: url,
      byteSize: typeof f.size === "number" && Number.isSafeInteger(f.size) && f.size >= 0 ? BigInt(f.size) : null,
      sortOrder: out.length,
    });
  }
  return out;
}

/** The other places the dataset is published. The URLs were checked when the proposal was submitted. */
export function platformLinks(p: DatasetProposal): Prisma.DatasetLinkCreateManyDatasetInput[] {
  return p.links.map((l, i) => ({
    url: l.url,
    label: l.label ?? null,
    hostingProvider: guessProviderOf(l.url) ?? "HTTP",
    sortOrder: i,
  }));
}

// ── Approval ─────────────────────────────────────────────────────────────────

export type ApprovalContext = {
  tx: Tx;
  reviewerId: string;
  note: string;
  level: VerificationLevel;
  proposal: DatasetProposal;
  resolutions: SourceResolution[];
  submission: {
    id: string;
    type: "EXTERNAL_REPOSITORY" | "DIRECT_UPLOAD";
    submitterId: string;
    repositoryUrl: string | null;
    detectedProvider: HostingProvider | null;
    inspectionStatus: string | null;
    inspectedUrl: string | null;
    retrievedMetadata: unknown;
    imageKey: string | null;
    files: AcceptedFile[];
  };
};

function externalId(retrieved: unknown): string | null {
  const v = ((retrieved ?? {}) as { external_id?: unknown }).external_id;
  return typeof v === "string" ? v.slice(0, 300) : null;
}

function inspected(s: ApprovalContext["submission"]): boolean {
  return s.inspectionStatus === "SUCCEEDED" && Boolean(s.repositoryUrl) && s.inspectedUrl === s.repositoryUrl;
}

/** NEW submission → a published dataset with version 1.0.0. Returns the dataset id and slug. */
export async function approveNewDataset(ctx: ApprovalContext): Promise<{ datasetId: string; slug: string }> {
  const { tx, proposal: p, submission: s } = ctx;
  const profile = await tx.contributorProfile.findUnique({ where: { userId: s.submitterId }, select: { id: true } });
  if (!profile) throw new ApprovalError({ _form: "contributorMissing" });

  const sources = await resolveSources(tx, p.sources, ctx.resolutions);
  const slug = await uniqueDatasetSlug(tx, p.title);
  const hosted = s.type === "DIRECT_UPLOAD";
  const provider: HostingProvider = hosted ? "SLOD" : (s.detectedProvider ?? "HTTP");
  const distributions = hosted
    ? uploadedDistributions(s.files)
    : s.repositoryUrl && inspected(s)
      ? repositoryDistributions(s.retrievedMetadata, s.repositoryUrl, provider)
      : [];
  const preview = hosted ? samplePreviewFromReports(s.files.map((f) => f.report)) : null;
  const links = platformLinks(p);

  const dataset = await tx.dataset.create({
    data: {
      ...datasetFieldsFromProposal(p),
      slug,
      contributorId: profile.id,
      imageKey: s.imageKey,
      publicationStatus: "PUBLISHED",
      verificationLevel: ctx.level,
      version: "1.0.0",
      samplePreview: preview ?? Prisma.DbNull,
      hostingProvider: provider,
      repositoryUrl: hosted ? null : s.repositoryUrl,
      repositoryExternalId: hosted || !inspected(s) ? null : externalId(s.retrievedMetadata),
      distributions: { createMany: { data: distributions } },
      sources: { createMany: { data: inOrder(sources) } },
      links: { createMany: { data: links } },
    },
    select: { id: true },
  });

  await tx.datasetVersion.create({
    data: {
      datasetId: dataset.id,
      version: "1.0.0",
      releaseNotes: null,
      snapshot: { proposal: p, sources } as unknown as Prisma.InputJsonValue,
      submissionId: s.id,
      approvedById: ctx.reviewerId,
    },
  });
  await tx.verificationRecord.create({
    data: { datasetId: dataset.id, level: ctx.level, previousLevel: null, reviewerId: ctx.reviewerId, rationale: ctx.note },
  });
  await recordAudit(tx, {
    actorId: ctx.reviewerId,
    action: "dataset.publish",
    entityType: "dataset",
    entityId: dataset.id,
    after: {
      slug,
      version: "1.0.0",
      verificationLevel: ctx.level,
      submissionId: s.id,
      distributions: distributions.length,
      links: links.length,
    },
  });
  // Automated checks start as soon as the record is public (§8.2); the worker fills in the run.
  await queueValidationRun(tx, dataset.id, "1.0.0", ctx.reviewerId);
  return { datasetId: dataset.id, slug };
}

/** "1.4.2" -> "1.5.0". Anything unparseable restarts the minor series. */
export function nextMinorVersion(version: string): string {
  const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(version);
  return m ? `${m[1]}.${Number(m[2]) + 1}.0` : "1.1.0";
}

/**
 * UPDATE submission → the live dataset takes the proposal. Source links are
 * diffed, not replaced: links to sources that are not public were never shown
 * to the contributor, so they are kept. New accepted files are added as
 * distributions; existing distributions stay.
 */
export async function approveDatasetUpdate(ctx: ApprovalContext & { datasetId: string; levelChanged: boolean }) {
  const { tx, proposal: p, submission: s } = ctx;
  const current = await tx.dataset.findUnique({
    where: { id: ctx.datasetId },
    select: {
      id: true,
      slug: true,
      version: true,
      verificationLevel: true,
      publicationStatus: true,
      repositoryUrl: true,
      imageKey: true,
      sources: { select: { id: true, sourceId: true, publicationId: true, source: { select: { isPublic: true } } } },
    },
  });
  if (!current) throw new ApprovalError({ _form: "datasetMissing" });

  const sources = await resolveSources(tx, p.sources, ctx.resolutions);
  const key = (x: { sourceId: string; publicationId: string | null }) => `${x.sourceId}:${x.publicationId ?? ""}`;
  const wanted = new Map(sources.map((x) => [key(x), x]));
  for (const link of current.sources) {
    if (!link.source.isPublic) continue; // never shown in the proposal: keep
    const match = wanted.get(key(link));
    if (match) {
      await tx.datasetSource.update({
        where: { id: link.id },
        data: { pageReference: match.pageReference, tableReference: match.tableReference, notes: match.notes },
      });
      wanted.delete(key(link));
    } else {
      await tx.datasetSource.delete({ where: { id: link.id } });
    }
  }
  if (wanted.size) {
    await tx.datasetSource.createMany({ data: inOrder([...wanted.values()]).map((x) => ({ ...x, datasetId: current.id })) });
  }

  const repositoryChanged = s.type === "EXTERNAL_REPOSITORY" && Boolean(s.repositoryUrl) && s.repositoryUrl !== current.repositoryUrl;
  let replacedDistributions = 0;
  if (repositoryChanged) {
    // Files listed from the old repository no longer describe the dataset. Hosted files stay.
    replacedDistributions = (await tx.datasetDistribution.deleteMany({ where: { datasetId: current.id, storageKey: null } })).count;
    const provider = s.detectedProvider ?? "HTTP";
    const listed = inspected(s) ? repositoryDistributions(s.retrievedMetadata, s.repositoryUrl!, provider) : [];
    if (listed.length) {
      await tx.datasetDistribution.createMany({ data: listed.map((d) => ({ ...d, datasetId: current.id })) });
    }
  }
  if (s.files.length) {
    const remaining = await tx.datasetDistribution.aggregate({ where: { datasetId: current.id }, _max: { sortOrder: true } });
    const nextOrder = (remaining._max.sortOrder ?? -1) + 1;
    await tx.datasetDistribution.createMany({
      data: uploadedDistributions(s.files, nextOrder).map((d) => ({ ...d, datasetId: current.id })),
    });
  }

  // Links have no hidden state (unlike sources), so the proposal's list replaces the old one.
  const links = platformLinks(p);
  await tx.datasetLink.deleteMany({ where: { datasetId: current.id } });
  if (links.length) await tx.datasetLink.createMany({ data: links.map((l) => ({ ...l, datasetId: current.id })) });

  const version = nextMinorVersion(current.version);
  const before = { version: current.version, verificationLevel: current.verificationLevel, repositoryUrl: current.repositoryUrl };
  await tx.dataset.update({
    where: { id: current.id },
    data: {
      ...datasetFieldsFromProposal(p),
      version,
      // No image in the proposal means the dataset keeps the one it has.
      ...(s.imageKey ? { imageKey: s.imageKey } : {}),
      ...(ctx.levelChanged ? { verificationLevel: ctx.level } : {}),
      ...(repositoryChanged
        ? {
            repositoryUrl: s.repositoryUrl,
            hostingProvider: s.detectedProvider ?? "HTTP",
            repositoryExternalId: inspected(s) ? externalId(s.retrievedMetadata) : null,
          }
        : {}),
    },
  });
  await tx.datasetVersion.create({
    data: {
      datasetId: current.id,
      version,
      snapshot: { proposal: p, sources } as unknown as Prisma.InputJsonValue,
      submissionId: s.id,
      approvedById: ctx.reviewerId,
    },
  });
  if (ctx.levelChanged && ctx.level !== current.verificationLevel) {
    await tx.verificationRecord.create({
      data: {
        datasetId: current.id,
        level: ctx.level,
        previousLevel: current.verificationLevel,
        reviewerId: ctx.reviewerId,
        rationale: ctx.note,
      },
    });
  }
  await recordAudit(tx, {
    actorId: ctx.reviewerId,
    action: "dataset.update",
    entityType: "dataset",
    entityId: current.id,
    before,
    after: {
      version,
      verificationLevel: ctx.levelChanged ? ctx.level : current.verificationLevel,
      repositoryUrl: repositoryChanged ? s.repositoryUrl : current.repositoryUrl,
      submissionId: s.id,
      addedFiles: s.files.length,
      links: links.length,
      ...(repositoryChanged ? { replacedDistributions } : {}),
    },
  });
  await queueValidationRun(tx, current.id, version, ctx.reviewerId);
  return { datasetId: current.id, slug: current.slug, replacedImageKey: s.imageKey ? current.imageKey : null };
}

/** Approved government-source suggestion → its private records become public. */
export async function approveSuggestion(
  tx: Tx,
  reviewerId: string,
  s: { id: string; suggestedSourceId: string | null; suggestedPublicationId: string | null },
) {
  if (s.suggestedSourceId) {
    const source = await tx.source.findUniqueOrThrow({
      where: { id: s.suggestedSourceId },
      select: { name: true, acronym: true, isPublic: true },
    });
    await tx.source.update({
      where: { id: s.suggestedSourceId },
      data: {
        isPublic: true,
        discoveryStatus: "APPROVED",
        lastReviewedAt: new Date(),
        // Private suggestions carry a throwaway slug; a public source gets a readable one.
        ...(source.isPublic ? {} : { slug: await uniqueSourceSlug(tx, source.name, source.acronym) }),
      },
    });
    await recordAudit(tx, {
      actorId: reviewerId,
      action: "source.publish",
      entityType: "source",
      entityId: s.suggestedSourceId,
      after: { isPublic: true, discoveryStatus: "APPROVED", submissionId: s.id },
    });
  }
  if (s.suggestedPublicationId) {
    const publication = await tx.publication.update({
      where: { id: s.suggestedPublicationId },
      data: { isPublic: true, discoveryStatus: "APPROVED" },
      select: { sourceId: true, source: { select: { isPublic: true } } },
    });
    if (!publication.source.isPublic) throw new ApprovalError({ _form: "sourceNotPublic" });
    await recordAudit(tx, {
      actorId: reviewerId,
      action: "publication.publish",
      entityType: "publication",
      entityId: s.suggestedPublicationId,
      after: { isPublic: true, discoveryStatus: "APPROVED", submissionId: s.id },
    });
  }
}
