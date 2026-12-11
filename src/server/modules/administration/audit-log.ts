import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { can, type Actor } from "@/server/authz/policy";
import { db } from "@/server/db";
import { isUuid } from "@/server/modules/contributions/service";

/** Read-only audit log for administrators. Entries are never edited or deleted here. */

export const AUDIT_PAGE_SIZE = 50;
export const AUDIT_ENTITY_TYPES = ["submission", "dataset", "category", "source", "publication", "user", "issue"] as const;

export async function listAuditLog(actor: Actor, options: { entityType?: string; entityId?: string; action?: string; page?: number } = {}) {
  if (!actor || !can(actor, "audit.read")) return { items: [], total: 0, page: 1, pageCount: 0 };
  const where: Prisma.AuditLogWhereInput = {
    ...(options.entityType && (AUDIT_ENTITY_TYPES as readonly string[]).includes(options.entityType)
      ? { entityType: options.entityType }
      : {}),
    ...(options.entityId && isUuid(options.entityId) ? { entityId: options.entityId } : {}),
    ...(options.action ? { action: { startsWith: options.action.slice(0, 60) } } : {}),
  };
  const total = await db.auditLog.count({ where });
  const pageCount = Math.ceil(total / AUDIT_PAGE_SIZE);
  const page = Math.min(Math.max(1, options.page ?? 1), Math.max(1, pageCount));
  const items = await db.auditLog.findMany({
    where,
    orderBy: [{ createdAt: "desc" }, { id: "asc" }],
    skip: (page - 1) * AUDIT_PAGE_SIZE,
    take: AUDIT_PAGE_SIZE,
    select: {
      id: true,
      action: true,
      entityType: true,
      entityId: true,
      before: true,
      after: true,
      metadata: true,
      createdAt: true,
      actor: { select: { name: true } },
    },
  });
  return { items, total, page, pageCount };
}
