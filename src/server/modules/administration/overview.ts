import "server-only";
import { can, type Actor } from "@/server/authz/policy";
import { db } from "@/server/db";
import { REVIEWABLE } from "@/server/modules/review/decide";

/** Counts and recent activity for /admin. Audit activity only for those who may read the audit log. */
export async function getAdminOverview(actor: Actor) {
  if (!actor || !can(actor, "submission.review")) return null;
  const [openReviews, needsChanges, published, archived, sourcesToReview, openIssues] = await Promise.all([
    db.submission.count({ where: { status: { in: REVIEWABLE } } }),
    db.submission.count({ where: { status: "NEEDS_CHANGES" } }),
    db.dataset.count({ where: { publicationStatus: "PUBLISHED" } }),
    db.dataset.count({ where: { publicationStatus: "ARCHIVED" } }),
    db.source.count({ where: { isPublic: false, discoveryStatus: { in: ["DISCOVERED", "PENDING_REVIEW"] } } }),
    db.issue.count({ where: { status: { in: ["OPEN", "ACKNOWLEDGED"] } } }),
  ]);
  const activity = can(actor, "audit.read")
    ? await db.auditLog.findMany({
        orderBy: { createdAt: "desc" },
        take: 10,
        select: { id: true, action: true, entityType: true, entityId: true, createdAt: true, actor: { select: { name: true } } },
      })
    : null;
  return { counts: { openReviews, needsChanges, published, archived, sourcesToReview, openIssues }, activity };
}
