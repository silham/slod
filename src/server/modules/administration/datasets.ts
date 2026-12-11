import "server-only";
import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { can, type Actor } from "@/server/authz/policy";
import { db } from "@/server/db";
import { recordAudit } from "@/server/lib/audit";
import { fieldErrors } from "@/server/modules/contributions/schemas";
import { fail, isUuid, type Result } from "@/server/modules/contributions/service";

/**
 * Catalogue management for editors: find any dataset (archived included),
 * archive or restore it, feature it on the home page, and set its
 * verification level with a recorded rationale. Every change and its audit
 * row commit together.
 */

export const DATASET_PAGE_SIZE = 25;
export const DATASET_STATUS_FILTERS = ["all", "PUBLISHED", "ARCHIVED"] as const;
export type DatasetStatusFilter = (typeof DATASET_STATUS_FILTERS)[number];

export async function listAdminDatasets(actor: Actor, options: { q?: string; status?: DatasetStatusFilter; page?: number } = {}) {
  if (!actor || !can(actor, "dataset.edit")) return { items: [], total: 0, page: 1, pageCount: 0 };
  const q = options.q?.trim().slice(0, 200);
  const where: Prisma.DatasetWhereInput = {
    ...(options.status && options.status !== "all" ? { publicationStatus: options.status } : {}),
    ...(q ? { OR: [{ title: { contains: q, mode: "insensitive" } }, { slug: { contains: q.toLowerCase() } }] } : {}),
  };
  const total = await db.dataset.count({ where });
  const pageCount = Math.ceil(total / DATASET_PAGE_SIZE);
  const page = Math.min(Math.max(1, options.page ?? 1), Math.max(1, pageCount));
  const items = await db.dataset.findMany({
    where,
    orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
    skip: (page - 1) * DATASET_PAGE_SIZE,
    take: DATASET_PAGE_SIZE,
    select: {
      id: true,
      slug: true,
      title: true,
      publicationStatus: true,
      verificationLevel: true,
      version: true,
      updatedAt: true,
      featured: { select: { id: true } },
      contributor: { select: { displayName: true, username: true } },
    },
  });
  return { items, total, page, pageCount };
}

export async function getAdminDataset(actor: Actor, id: string) {
  if (!actor || !can(actor, "dataset.edit") || !isUuid(id)) return null;
  return db.dataset.findUnique({
    where: { id },
    select: {
      id: true,
      slug: true,
      title: true,
      summary: true,
      publicationStatus: true,
      verificationLevel: true,
      version: true,
      hostingProvider: true,
      repositoryUrl: true,
      imageKey: true,
      category: { select: { name: true, imageKey: true } },
      createdAt: true,
      updatedAt: true,
      featured: { select: { id: true, note: true, featuredFrom: true } },
      contributor: { select: { displayName: true, username: true } },
      distributions: {
        orderBy: { sortOrder: "asc" },
        select: { id: true, title: true, format: true, hostingProvider: true, availabilityStatus: true, storageKey: true, accessUrl: true },
      },
      versions: { orderBy: { publishedAt: "desc" }, select: { id: true, version: true, publishedAt: true, submissionId: true } },
      verificationRecords: {
        orderBy: { createdAt: "desc" },
        select: { id: true, level: true, previousLevel: true, rationale: true, createdAt: true, reviewer: { select: { name: true } } },
      },
      submissions: {
        where: { status: { not: "DRAFT" } },
        orderBy: { createdAt: "desc" },
        select: { id: true, kind: true, status: true, createdAt: true },
      },
      _count: { select: { issues: { where: { status: { in: ["OPEN", "ACKNOWLEDGED"] } } } } },
    },
  });
}
export type AdminDataset = NonNullable<Awaited<ReturnType<typeof getAdminDataset>>>;

const reasonSchema = z.string().trim().min(3, "tooShort").max(2_000, "tooLong");

/** Archive (hide from every public surface) or restore. A reason is recorded in the audit log. */
export async function setDatasetArchived(
  actor: Actor,
  id: string,
  archived: boolean,
  rawReason: unknown,
): Promise<Result<{ slug: string }>> {
  if (!actor || !can(actor, "dataset.archive") || !isUuid(id)) return fail("notFound");
  const reason = reasonSchema.safeParse(rawReason);
  if (!reason.success) return { ok: false, errors: { reason: reason.error.issues[0]?.message ?? "invalid" } };
  const from = archived ? "PUBLISHED" : "ARCHIVED";
  const to = archived ? "ARCHIVED" : "PUBLISHED";
  const dataset = await db.dataset.findUnique({ where: { id }, select: { slug: true, publicationStatus: true } });
  if (!dataset) return fail("notFound");
  if (dataset.publicationStatus !== from) return fail("conflict");
  const ok = await db.$transaction(async (tx) => {
    const updated = await tx.dataset.updateMany({ where: { id, publicationStatus: from }, data: { publicationStatus: to } });
    if (updated.count !== 1) return false;
    // An archived dataset is never featured.
    if (archived) await tx.featuredDataset.deleteMany({ where: { datasetId: id } });
    await recordAudit(tx, {
      actorId: actor.userId,
      action: archived ? "dataset.archive" : "dataset.restore",
      entityType: "dataset",
      entityId: id,
      before: { publicationStatus: from },
      after: { publicationStatus: to },
      metadata: { reason: reason.data },
    });
    return true;
  });
  return ok ? { ok: true, slug: dataset.slug } : fail("conflict");
}

export async function setDatasetFeatured(actor: Actor, id: string, featured: boolean): Promise<Result> {
  if (!actor || !can(actor, "dataset.feature") || !isUuid(id)) return fail("notFound");
  const dataset = await db.dataset.findUnique({ where: { id }, select: { publicationStatus: true, featured: { select: { id: true } } } });
  if (!dataset) return fail("notFound");
  if (featured && dataset.publicationStatus !== "PUBLISHED") return fail("notPublished");
  if (Boolean(dataset.featured) === featured) return { ok: true };
  await db.$transaction(async (tx) => {
    if (featured) {
      const last = await tx.featuredDataset.aggregate({ _max: { position: true } });
      await tx.featuredDataset.create({ data: { datasetId: id, position: (last._max.position ?? -1) + 1, createdById: actor.userId } });
    } else {
      await tx.featuredDataset.deleteMany({ where: { datasetId: id } });
    }
    await recordAudit(tx, {
      actorId: actor.userId,
      action: featured ? "dataset.feature" : "dataset.unfeature",
      entityType: "dataset",
      entityId: id,
    });
  });
  return { ok: true };
}

const levelSchema = z.object({
  level: z.enum(["COMMUNITY_SUBMITTED", "METADATA_REVIEWED", "DATA_VALIDATED"], "required"),
  rationale: reasonSchema,
});

/** The latest completed automated validation run, with its failing required checks and files read. */
export async function latestCompletedRun(datasetId: string) {
  const run = await db.validationRun.findFirst({
    where: { datasetId, kind: "AUTOMATED", status: "COMPLETED" },
    orderBy: [{ finishedAt: "desc" }, { createdAt: "desc" }],
    select: { id: true, datasetVersion: true },
  });
  if (!run) return null;
  const [requiredFailures, readableFiles] = await Promise.all([
    db.validationResult.count({ where: { runId: run.id, severity: "REQUIRED", outcome: { in: ["FAIL", "ERROR"] } } }),
    db.validationResult.count({ where: { runId: run.id, checkKey: "file_readability", outcome: "PASS" } }),
  ]);
  return { ...run, requiredFailures, readableFiles };
}

/**
 * Set the verification level. DATA_VALIDATED says documented checks were run
 * on this version, so it needs the latest completed automated run to cover the
 * dataset's current version with no required check failing. Optional checks
 * may fail (§8.3): they inform the reviewer's rationale but do not block.
 */
export async function setVerificationLevel(actor: Actor, id: string, raw: unknown): Promise<Result> {
  if (!actor || !can(actor, "verification.set") || !isUuid(id)) return fail("notFound");
  const parsed = levelSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, errors: fieldErrors(parsed.error) };
  const { level, rationale } = parsed.data;
  const dataset = await db.dataset.findUnique({ where: { id }, select: { verificationLevel: true, version: true } });
  if (!dataset) return fail("notFound");
  if (dataset.verificationLevel === level) return { ok: true };
  let validationRunId: string | null = null;
  if (level === "DATA_VALIDATED") {
    const run = await latestCompletedRun(id);
    if (!run || run.datasetVersion !== dataset.version) return fail("needsValidationRun", "level");
    if (run.requiredFailures > 0) return fail("requiredChecksFailed", "level");
    // "Data validated" says the data's structure was inspected, so at least one file must have been read.
    if (run.readableFiles === 0) return fail("noDataChecked", "level");
    validationRunId = run.id;
  }
  await db.$transaction(async (tx) => {
    const updated = await tx.dataset.updateMany({
      where: { id, verificationLevel: dataset.verificationLevel },
      data: { verificationLevel: level },
    });
    if (updated.count !== 1) throw new Error("Verification level changed concurrently");
    await tx.verificationRecord.create({
      data: { datasetId: id, level, previousLevel: dataset.verificationLevel, reviewerId: actor.userId, rationale, validationRunId },
    });
    await recordAudit(tx, {
      actorId: actor.userId,
      action: "dataset.verification",
      entityType: "dataset",
      entityId: id,
      before: { verificationLevel: dataset.verificationLevel },
      after: { verificationLevel: level },
    });
  });
  return { ok: true };
}
