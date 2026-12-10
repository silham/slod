import "server-only";
import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { can, type Actor } from "@/server/authz/policy";
import { db, type Tx } from "@/server/db";
import { recordAudit } from "@/server/lib/audit";
import { enqueueJob } from "@/server/lib/jobs";
import { fieldErrors } from "@/server/modules/contributions/schemas";
import { fail, isUuid, type Result } from "@/server/modules/contributions/service";

/**
 * Quality management (§12 "Quality Management"): validation runs, re-running
 * validation, availability checks on demand and manual findings.
 *
 * Automated runs are created here (QUEUED) together with their
 * `dataset.validate` job, in one transaction; the worker fills in the results.
 * Manual findings are recorded as a MANUAL run with one result, so they sit in
 * the same history as automated runs and are shown publicly alongside them.
 */

export const RUNS_PER_PAGE = 50;
/** A queued or running run older than this is treated as stuck (no worker, or it died). */
export const STALE_RUN_MS = 2 * 60 * 60 * 1000;
export const MANUAL_OUTCOMES = ["PASS", "WARN", "FAIL"] as const;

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
      kind: true,
      status: true,
      validatorVersion: true,
      datasetVersion: true,
      summary: true,
      finishedAt: true,
      createdAt: true,
      dataset: { select: { id: true, title: true } },
      submission: { select: { id: true } },
    },
  });
  return { items, total, page, pageCount };
}

export async function getValidationRun(actor: Actor, id: string) {
  if (!actor || !can(actor, "validation.read") || !isUuid(id)) return null;
  return db.validationRun.findUnique({
    where: { id },
    select: {
      id: true,
      kind: true,
      status: true,
      validatorVersion: true,
      datasetVersion: true,
      summary: true,
      startedAt: true,
      finishedAt: true,
      createdAt: true,
      triggeredBy: { select: { name: true } },
      dataset: { select: { id: true, title: true, slug: true, publicationStatus: true } },
      submission: { select: { id: true } },
      results: {
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        select: {
          id: true,
          checkKey: true,
          severity: true,
          outcome: true,
          message: true,
          details: true,
          distribution: { select: { id: true, title: true, format: true } },
        },
      },
    },
  });
}

/** Everything the admin dataset page shows about quality: recent runs, pending work and latest checks. */
export async function getDatasetQuality(actor: Actor, datasetId: string) {
  if (!actor || !can(actor, "validation.read") || !isUuid(datasetId)) return null;
  const [runs, checks, pendingCheck] = await Promise.all([
    db.validationRun.findMany({
      where: { datasetId },
      orderBy: { createdAt: "desc" },
      take: 10,
      select: {
        id: true,
        kind: true,
        status: true,
        datasetVersion: true,
        summary: true,
        createdAt: true,
        finishedAt: true,
        triggeredBy: { select: { name: true } },
        results: { where: { checkKey: "manual_finding" }, take: 1, select: { outcome: true, message: true } },
      },
    }),
    db.repositoryCheck.findMany({
      where: { datasetId },
      orderBy: { checkedAt: "desc" },
      distinct: ["url"],
      take: 25,
      select: { id: true, url: true, status: true, httpStatus: true, error: true, checkedAt: true },
    }),
    pendingAvailabilityJob(db, datasetId),
  ]);
  return { runs, checks, availabilityPending: pendingCheck !== null };
}

function pendingAvailabilityJob(client: Tx | typeof db, datasetId: string) {
  return client.job.findFirst({
    where: {
      type: "availability.check",
      status: { in: ["QUEUED", "RUNNING", "FAILED"] },
      payload: { path: ["datasetId"], equals: datasetId },
    },
    select: { id: true },
  });
}

/**
 * Queue an automated validation run for a dataset inside the caller's
 * transaction. Used by "Run validation" and by approval. Queued or running
 * runs older than STALE_RUN_MS are marked FAILED first, so a dead worker never
 * blocks re-running for good. Returns null when a recent run is still pending.
 */
export async function queueValidationRun(tx: Tx, datasetId: string, datasetVersion: string, actorId: string | null) {
  const cutoff = new Date(Date.now() - STALE_RUN_MS);
  await tx.validationRun.updateMany({
    where: { datasetId, kind: "AUTOMATED", status: { in: ["QUEUED", "RUNNING"] }, createdAt: { lt: cutoff } },
    data: { status: "FAILED", finishedAt: new Date(), summary: { error: "stale" } },
  });
  const pending = await tx.validationRun.findFirst({
    where: { datasetId, kind: "AUTOMATED", status: { in: ["QUEUED", "RUNNING"] } },
    select: { id: true },
  });
  if (pending) return null;
  const run = await tx.validationRun.create({
    data: { datasetId, datasetVersion, kind: "AUTOMATED", validatorVersion: "pending", triggeredById: actorId },
    select: { id: true },
  });
  await enqueueJob(tx, "dataset.validate", { runId: run.id }, { maxAttempts: 3 });
  return run;
}

async function loadPublished(id: string) {
  if (!isUuid(id)) return null;
  return db.dataset.findFirst({
    where: { id, publicationStatus: "PUBLISHED" },
    select: { id: true, version: true, repositoryUrl: true },
  });
}

export async function requestValidation(actor: Actor, datasetId: string): Promise<Result<{ runId: string }>> {
  if (!actor || actor.banned || !can(actor, "validation.rerun")) return fail("notFound");
  const dataset = await loadPublished(datasetId);
  if (!dataset) return fail("notFound");
  const run = await db.$transaction(async (tx) => {
    const created = await queueValidationRun(tx, dataset.id, dataset.version, actor.userId);
    if (created) {
      await recordAudit(tx, {
        actorId: actor.userId,
        action: "dataset.validation_requested",
        entityType: "dataset",
        entityId: dataset.id,
        metadata: { runId: created.id },
      });
    }
    return created;
  });
  if (!run) return fail("validationPending");
  return { ok: true, runId: run.id };
}

export async function requestAvailabilityCheck(actor: Actor, datasetId: string): Promise<Result> {
  if (!actor || actor.banned || !can(actor, "validation.rerun")) return fail("notFound");
  const dataset = await loadPublished(datasetId);
  if (!dataset) return fail("notFound");
  const queued = await db.$transaction(async (tx) => {
    if (await pendingAvailabilityJob(tx, dataset.id)) return false;
    await enqueueJob(tx, "availability.check", { datasetId: dataset.id }, { maxAttempts: 3 });
    await recordAudit(tx, {
      actorId: actor.userId,
      action: "dataset.availability_requested",
      entityType: "dataset",
      entityId: dataset.id,
    });
    return true;
  });
  return queued ? { ok: true } : fail("checkPending");
}

const findingSchema = z.object({
  outcome: z.enum(MANUAL_OUTCOMES, "required"),
  note: z.string().trim().min(10, "tooShort").max(2_000, "tooLong"),
});

/** A reviewer's finding (§12 "Record manual findings"). Shown publicly in the Quality Report. */
export async function recordManualFinding(actor: Actor, datasetId: string, raw: unknown): Promise<Result> {
  if (!actor || actor.banned || !can(actor, "validation.rerun")) return fail("notFound");
  const parsed = findingSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, errors: fieldErrors(parsed.error) };
  const dataset = await loadPublished(datasetId);
  if (!dataset) return fail("notFound");
  const { outcome, note } = parsed.data;
  const now = new Date();
  const summary: Prisma.InputJsonObject = {
    checks: 1,
    passed: outcome === "PASS" ? 1 : 0,
    warnings: outcome === "WARN" ? 1 : 0,
    failed: outcome === "FAIL" ? 1 : 0,
    skipped: 0,
    errors: 0,
    requiredFailed: 0,
  };
  await db.$transaction(async (tx) => {
    const run = await tx.validationRun.create({
      data: {
        datasetId: dataset.id,
        datasetVersion: dataset.version,
        kind: "MANUAL",
        status: "COMPLETED",
        validatorVersion: "manual",
        triggeredById: actor.userId,
        startedAt: now,
        finishedAt: now,
        summary,
        results: { create: { checkKey: "manual_finding", severity: "OPTIONAL", outcome, message: note } },
      },
      select: { id: true },
    });
    await recordAudit(tx, {
      actorId: actor.userId,
      action: "dataset.manual_finding",
      entityType: "dataset",
      entityId: dataset.id,
      after: { outcome },
      metadata: { runId: run.id },
    });
  });
  return { ok: true };
}
