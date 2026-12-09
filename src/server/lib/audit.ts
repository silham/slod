import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import type { Tx } from "@/server/db";

export type AuditEntry = {
  actorId: string | null;
  /** Dotted verb, e.g. "submission.approve", "dataset.archive", "user.role_change". */
  action: string;
  entityType: string;
  entityId: string;
  before?: Prisma.InputJsonValue;
  after?: Prisma.InputJsonValue;
  metadata?: Prisma.InputJsonValue;
};

/**
 * Record an administrative action. Must be called with the transaction client
 * of the action being recorded, so the change and its audit row commit or roll
 * back together. There is deliberately no non-transactional variant.
 */
export async function recordAudit(tx: Tx, entry: AuditEntry) {
  return tx.auditLog.create({
    data: {
      actorId: entry.actorId,
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId,
      before: entry.before,
      after: entry.after,
      metadata: entry.metadata,
    },
  });
}
