import "server-only";
import { z } from "zod";
import type { IssueStatus } from "@/generated/prisma/enums";
import { can, type Actor } from "@/server/authz/policy";
import { db } from "@/server/db";
import { recordAudit } from "@/server/lib/audit";
import { publishedDatasetWhere } from "@/server/modules/catalogue/published";
import { fieldErrors } from "@/server/modules/contributions/schemas";
import { fail, isUuid, type Result } from "@/server/modules/contributions/service";
import { ISSUE_TYPES } from "./issue-types";

export { ISSUE_TYPES };

/**
 * Problem reports on published datasets (§ issue reporting, Phase 1 minimal):
 * signed-in users report, reviewers triage. The full issue workflow is Phase 2.
 */

export const ISSUE_STATUSES = ["OPEN", "ACKNOWLEDGED", "RESOLVED", "DISMISSED"] as const satisfies readonly IssueStatus[];
export const ISSUE_FILTERS = ["open", "closed", "all"] as const;
export type IssueFilter = (typeof ISSUE_FILTERS)[number];
export const ISSUES_PER_DAY = 10;

const reportSchema = z.object({
  type: z.enum(ISSUE_TYPES, "required"),
  description: z.string().trim().min(10, "tooShort").max(5_000, "tooLong"),
});

export async function reportIssue(actor: Actor, datasetId: string, raw: unknown): Promise<Result> {
  // Reports need an account so they can be rate limited and followed up.
  if (!actor || actor.banned || !can(actor, "issue.report") || !isUuid(datasetId)) return fail("signInToReport");
  const parsed = reportSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, errors: fieldErrors(parsed.error) };
  const dataset = await db.dataset.findFirst({ where: { ...publishedDatasetWhere, id: datasetId }, select: { id: true } });
  if (!dataset) return fail("notFound");
  const recent = await db.issue.count({ where: { reporterId: actor.userId, createdAt: { gte: new Date(Date.now() - 86_400_000) } } });
  if (recent >= ISSUES_PER_DAY) return fail("rateLimited");
  await db.issue.create({ data: { datasetId, reporterId: actor.userId, type: parsed.data.type, description: parsed.data.description } });
  return { ok: true };
}

export async function listIssues(actor: Actor, filter: IssueFilter = "open") {
  if (!actor || !can(actor, "issue.manage")) return [];
  const statuses: IssueStatus[] =
    filter === "open" ? ["OPEN", "ACKNOWLEDGED"] : filter === "closed" ? ["RESOLVED", "DISMISSED"] : [...ISSUE_STATUSES];
  return db.issue.findMany({
    where: { status: { in: statuses } },
    orderBy: [{ createdAt: filter === "open" ? "asc" : "desc" }],
    take: 200,
    select: {
      id: true,
      type: true,
      description: true,
      status: true,
      resolutionNote: true,
      createdAt: true,
      dataset: { select: { id: true, slug: true, title: true } },
      reporter: { select: { name: true } },
    },
  });
}

const statusSchema = z.object({
  status: z.enum(ISSUE_STATUSES, "required"),
  note: z.string().trim().max(2_000, "tooLong").optional(),
});

export async function setIssueStatus(actor: Actor, id: string, raw: unknown): Promise<Result> {
  if (!actor || !can(actor, "issue.manage") || !isUuid(id)) return fail("notFound");
  const parsed = statusSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, errors: fieldErrors(parsed.error) };
  const issue = await db.issue.findUnique({ where: { id }, select: { status: true } });
  if (!issue) return fail("notFound");
  const { status, note } = parsed.data;
  const closed = status === "RESOLVED" || status === "DISMISSED";
  await db.$transaction(async (tx) => {
    await tx.issue.update({
      where: { id },
      data: { status, ...(note ? { resolutionNote: note } : {}), resolvedAt: closed ? new Date() : null },
    });
    await recordAudit(tx, {
      actorId: actor.userId,
      action: "issue.status",
      entityType: "issue",
      entityId: id,
      before: { status: issue.status },
      after: { status },
    });
  });
  return { ok: true };
}
