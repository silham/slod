import "server-only";
import { can, type Actor } from "@/server/authz/policy";
import { db } from "@/server/db";

/** Read-only list of validation runs. Re-running and manual findings arrive with the M4 validation suite. */

export const RUNS_PER_PAGE = 50;

export async function listValidationRuns(actor: Actor, options: { page?: number } = {}) {
  if (!actor || !can(actor, "validation.read")) return { items: [], total: 0, page: 1, pageCount: 0 };
  const total = await db.validationRun.count();
  const pageCount = Math.ceil(total / RUNS_PER_PAGE);
  const page = Math.min(Math.max(1, options.page ?? 1), Math.max(1, pageCount));
  const items = await db.validationRun.findMany({
    orderBy: [{ createdAt: "desc" }, { id: "asc" }],
    skip: (page - 1) * RUNS_PER_PAGE,
    take: RUNS_PER_PAGE,
    select: {
      id: true,
      status: true,
      validatorVersion: true,
      summary: true,
      finishedAt: true,
      createdAt: true,
      dataset: { select: { id: true, title: true } },
      submission: { select: { id: true } },
    },
  });
  return { items, total, page, pageCount };
}
