import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import type { SourceDiscoveryStatus } from "@/generated/prisma/enums";
import { can, type Actor } from "@/server/authz/policy";
import { db } from "@/server/db";
import { recordAudit } from "@/server/lib/audit";
import { fail, isUuid, type Result } from "@/server/modules/contributions/service";

/**
 * Source registry management for editors: visibility and discovery status of
 * sources and their publications. A publication can be public only while its
 * source is; hiding a source that public datasets cite is refused, because
 * those datasets would lose their provenance.
 */

export const DISCOVERY_STATUSES = [
  "DISCOVERED",
  "PENDING_REVIEW",
  "APPROVED",
  "EXTRACTION_PLANNED",
  "PROCESSING",
  "PROCESSED",
  "ARCHIVED",
] as const satisfies readonly SourceDiscoveryStatus[];

export const SOURCE_FILTERS = ["all", "public", "private"] as const;
export type SourceFilter = (typeof SOURCE_FILTERS)[number];
export const SOURCE_PAGE_SIZE = 25;

export async function listAdminSources(
  actor: Actor,
  options: { q?: string; filter?: SourceFilter; status?: SourceDiscoveryStatus; page?: number } = {},
) {
  if (!actor || !can(actor, "source.manage")) return { items: [], total: 0, page: 1, pageCount: 0 };
  const q = options.q?.trim().slice(0, 200);
  const where: Prisma.SourceWhereInput = {
    ...(options.filter === "public" ? { isPublic: true } : options.filter === "private" ? { isPublic: false } : {}),
    ...(options.status ? { discoveryStatus: options.status } : {}),
    ...(q ? { OR: [{ name: { contains: q, mode: "insensitive" } }, { acronym: { contains: q, mode: "insensitive" } }] } : {}),
  };
  const total = await db.source.count({ where });
  const pageCount = Math.ceil(total / SOURCE_PAGE_SIZE);
  const page = Math.min(Math.max(1, options.page ?? 1), Math.max(1, pageCount));
  const items = await db.source.findMany({
    where,
    orderBy: [{ name: "asc" }, { id: "asc" }],
    skip: (page - 1) * SOURCE_PAGE_SIZE,
    take: SOURCE_PAGE_SIZE,
    select: {
      id: true,
      slug: true,
      name: true,
      acronym: true,
      institutionType: true,
      isPublic: true,
      discoveryStatus: true,
      _count: { select: { publications: true, datasets: true } },
    },
  });
  return { items, total, page, pageCount };
}

export async function getAdminSource(actor: Actor, id: string) {
  if (!actor || !can(actor, "source.manage") || !isUuid(id)) return null;
  return db.source.findUnique({
    where: { id },
    select: {
      id: true,
      slug: true,
      name: true,
      acronym: true,
      website: true,
      institutionType: true,
      isPublic: true,
      discoveryStatus: true,
      lastReviewedAt: true,
      publications: {
        orderBy: [{ publicationYear: "desc" }, { title: "asc" }],
        select: { id: true, title: true, url: true, publicationType: true, publicationYear: true, isPublic: true, discoveryStatus: true },
      },
      suggestions: { select: { id: true, status: true } },
      _count: { select: { datasets: true } },
    },
  });
}
export type AdminSource = NonNullable<Awaited<ReturnType<typeof getAdminSource>>>;

/** Datasets on public surfaces that cite this source (or publication). */
async function publishedCitations(where: Prisma.DatasetSourceWhereInput) {
  return db.datasetSource.count({ where: { ...where, dataset: { publicationStatus: "PUBLISHED" } } });
}

export async function updateSourceState(
  actor: Actor,
  id: string,
  change: { isPublic?: boolean; discoveryStatus?: string },
): Promise<Result> {
  if (!actor || !can(actor, "source.manage") || !isUuid(id)) return fail("notFound");
  const status = change.discoveryStatus;
  if (status !== undefined && !(DISCOVERY_STATUSES as readonly string[]).includes(status)) return fail("invalid", "discoveryStatus");
  const source = await db.source.findUnique({ where: { id }, select: { isPublic: true, discoveryStatus: true } });
  if (!source) return fail("notFound");
  const isPublic = change.isPublic ?? source.isPublic;
  const discoveryStatus = (status as SourceDiscoveryStatus | undefined) ?? source.discoveryStatus;
  if (isPublic === source.isPublic && discoveryStatus === source.discoveryStatus) return { ok: true };
  if (!isPublic && source.isPublic && (await publishedCitations({ sourceId: id }))) return fail("sourceInUse");

  await db.$transaction(async (tx) => {
    await tx.source.update({ where: { id }, data: { isPublic, discoveryStatus, lastReviewedAt: new Date() } });
    // Publications cannot outlive their source's visibility.
    if (!isPublic) await tx.publication.updateMany({ where: { sourceId: id, isPublic: true }, data: { isPublic: false } });
    await recordAudit(tx, {
      actorId: actor.userId,
      action: "source.update",
      entityType: "source",
      entityId: id,
      before: { isPublic: source.isPublic, discoveryStatus: source.discoveryStatus },
      after: { isPublic, discoveryStatus },
    });
  });
  return { ok: true };
}

export async function updatePublicationState(
  actor: Actor,
  id: string,
  change: { isPublic?: boolean; discoveryStatus?: string },
): Promise<Result<{ sourceId: string }>> {
  if (!actor || !can(actor, "source.manage") || !isUuid(id)) return fail("notFound");
  const status = change.discoveryStatus;
  if (status !== undefined && !(DISCOVERY_STATUSES as readonly string[]).includes(status)) return fail("invalid", "discoveryStatus");
  const pub = await db.publication.findUnique({
    where: { id },
    select: { sourceId: true, isPublic: true, discoveryStatus: true, source: { select: { isPublic: true } } },
  });
  if (!pub) return fail("notFound");
  const isPublic = change.isPublic ?? pub.isPublic;
  const discoveryStatus = (status as SourceDiscoveryStatus | undefined) ?? pub.discoveryStatus;
  if (isPublic && !pub.source.isPublic) return fail("sourceNotPublic");
  if (!isPublic && pub.isPublic && (await publishedCitations({ publicationId: id }))) return fail("publicationInUse");
  if (isPublic === pub.isPublic && discoveryStatus === pub.discoveryStatus) return { ok: true, sourceId: pub.sourceId };

  await db.$transaction(async (tx) => {
    await tx.publication.update({ where: { id }, data: { isPublic, discoveryStatus } });
    await recordAudit(tx, {
      actorId: actor.userId,
      action: "publication.update",
      entityType: "publication",
      entityId: id,
      before: { isPublic: pub.isPublic, discoveryStatus: pub.discoveryStatus },
      after: { isPublic, discoveryStatus },
    });
  });
  return { ok: true, sourceId: pub.sourceId };
}
