import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Actor } from "@/server/authz/policy";
import { db } from "@/server/db";
import { getPublishedDataset } from "@/server/modules/catalogue/queries";
import { setVerificationLevel } from "@/server/modules/administration/datasets";
import {
  getDatasetQuality,
  recordManualFinding,
  requestAvailabilityCheck,
  requestValidation,
  STALE_RUN_MS,
} from "@/server/modules/administration/quality";

/**
 * Quality management: queuing validation and availability checks, manual
 * findings (public), and the evidence "Data validated" requires. The worker
 * side of runs is covered by the worker's own tests; here runs are completed
 * by hand. Uses its own users and datasets; removes them afterwards. A dev
 * worker polling the same database could claim a queued run between two calls
 * (it polls every 2s); stop it if a pending-state assertion ever flakes.
 */

const TAG = `it-quality-${Date.now()}`;
type Role = NonNullable<Actor>["role"];

let contributor: NonNullable<Actor>;
let reviewer: NonNullable<Actor>;
let editor: NonNullable<Actor>;
let datasetId: string;
let datasetSlug: string;
let archivedId: string;

async function makeUser(key: string, role: Role): Promise<NonNullable<Actor>> {
  const user = await db.user.create({
    data: {
      name: `${TAG} ${key}`,
      email: `${TAG}-${key}@example.test`,
      emailVerified: true,
      role,
      profile: { create: { username: `${TAG}-${key}`, displayName: `${TAG} ${key}` } },
    },
  });
  return { userId: user.id, role, emailVerified: true, banned: false };
}

const jobsFor = (type: string, key: string, value: string) =>
  db.job.findMany({ where: { type, payload: { path: [key], equals: value } }, select: { id: true, status: true } });

const audits = async (entityId: string) =>
  (await db.auditLog.findMany({ where: { entityId }, orderBy: { createdAt: "asc" }, select: { action: true } })).map((a) => a.action);

beforeAll(async () => {
  [contributor, reviewer, editor] = await Promise.all([
    makeUser("contributor", "contributor"),
    makeUser("reviewer", "reviewer"),
    makeUser("editor", "editor"),
  ]);
  const category = await db.category.findFirstOrThrow({ where: { parentId: null, isActive: true }, select: { id: true } });
  const profile = await db.contributorProfile.findUniqueOrThrow({ where: { userId: contributor.userId }, select: { id: true } });
  const base = {
    summary: "A dataset for quality tests.",
    description: "A dataset for quality tests, removed afterwards.",
    categoryId: category.id,
    contributorId: profile.id,
    licenseId: "CC-BY-4.0",
    version: "1.2.0",
  };
  const dataset = await db.dataset.create({
    data: { ...base, slug: `${TAG}-dataset`, title: `${TAG} Dataset`, repositoryUrl: "https://huggingface.co/datasets/example/x" },
  });
  datasetId = dataset.id;
  datasetSlug = dataset.slug;
  const archived = await db.dataset.create({
    data: { ...base, slug: `${TAG}-archived`, title: `${TAG} Archived`, publicationStatus: "ARCHIVED" },
  });
  archivedId = archived.id;
});

afterAll(async () => {
  const ids = [contributor, reviewer, editor].filter(Boolean).map((u) => u.userId);
  await db.job.deleteMany({ where: { type: "availability.check", payload: { path: ["datasetId"], equals: datasetId } } });
  const runIds = (await db.validationRun.findMany({ where: { datasetId: { in: [datasetId, archivedId] } }, select: { id: true } })).map(
    (r) => r.id,
  );
  for (const runId of runIds) await db.job.deleteMany({ where: { type: "dataset.validate", payload: { path: ["runId"], equals: runId } } });
  await db.auditLog.deleteMany({ where: { OR: [{ actorId: { in: ids } }, { entityId: { in: [datasetId, archivedId] } }] } });
  await db.dataset.deleteMany({ where: { id: { in: [datasetId, archivedId] } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
  await db.$disconnect();
});

describe("requestValidation", () => {
  it("queues one automated run for the current version, with its job and audit row", async () => {
    expect(await requestValidation(contributor, datasetId)).toEqual({ ok: false, errors: { _form: "notFound" } });
    expect(await requestValidation(reviewer, archivedId)).toEqual({ ok: false, errors: { _form: "notFound" } });

    const result = await requestValidation(reviewer, datasetId);
    expect(result).toMatchObject({ ok: true });
    const runId = (result as { runId: string }).runId;
    const run = await db.validationRun.findUniqueOrThrow({ where: { id: runId } });
    expect(run).toMatchObject({ kind: "AUTOMATED", status: "QUEUED", datasetVersion: "1.2.0", triggeredById: reviewer.userId });
    expect(await jobsFor("dataset.validate", "runId", runId)).toEqual([expect.objectContaining({ status: "QUEUED" })]);
    expect(await audits(datasetId)).toContain("dataset.validation_requested");

    // A second request while one is pending is refused rather than piling up runs.
    expect(await requestValidation(editor, datasetId)).toEqual({ ok: false, errors: { _form: "validationPending" } });
  });

  it("a run stuck longer than the stale limit is failed so validation can run again", async () => {
    // Set up a stuck run explicitly (a dev worker sharing this database may have finished the earlier one).
    const pending = await db.validationRun.create({
      data: {
        datasetId,
        datasetVersion: "1.2.0",
        status: "RUNNING",
        validatorVersion: "pending",
        createdAt: new Date(Date.now() - STALE_RUN_MS - 60_000),
      },
    });
    await db.validationRun.updateMany({ where: { datasetId, status: "QUEUED" }, data: { status: "FAILED" } });

    const result = await requestValidation(reviewer, datasetId);
    expect(result).toMatchObject({ ok: true });
    expect(await db.validationRun.findUniqueOrThrow({ where: { id: pending.id } })).toMatchObject({
      status: "FAILED",
      summary: { error: "stale" },
    });
    // Leave nothing pending for the gate tests below.
    await db.validationRun.updateMany({ where: { datasetId, status: "QUEUED" }, data: { status: "FAILED" } });
  });
});

describe("requestAvailabilityCheck", () => {
  it("queues one check job at a time and audits it", async () => {
    expect(await requestAvailabilityCheck(contributor, datasetId)).toEqual({ ok: false, errors: { _form: "notFound" } });
    expect(await requestAvailabilityCheck(reviewer, datasetId)).toEqual({ ok: true });
    expect(await requestAvailabilityCheck(reviewer, datasetId)).toEqual({ ok: false, errors: { _form: "checkPending" } });
    expect(await jobsFor("availability.check", "datasetId", datasetId)).toHaveLength(1);
    expect(await audits(datasetId)).toContain("dataset.availability_requested");
    expect((await getDatasetQuality(reviewer, datasetId))?.availabilityPending).toBe(true);
    expect(await getDatasetQuality(contributor, datasetId)).toBeNull();
  });
});

describe("recordManualFinding", () => {
  it("validates input, records a manual run, and shows it in the public Quality Report", async () => {
    expect(await recordManualFinding(contributor, datasetId, { outcome: "PASS", note: "Checked the totals by hand." })).toEqual({
      ok: false,
      errors: { _form: "notFound" },
    });
    expect(await recordManualFinding(reviewer, datasetId, { outcome: "PASS", note: "short" })).toMatchObject({
      ok: false,
      errors: { note: "tooShort" },
    });
    expect(await recordManualFinding(reviewer, datasetId, { outcome: "ERROR", note: "Checked the totals by hand." })).toMatchObject({
      ok: false,
      errors: { outcome: expect.any(String) },
    });

    const note = `${TAG}: district totals match the published report, table 4.2.`;
    expect(await recordManualFinding(reviewer, datasetId, { outcome: "WARN", note })).toEqual({ ok: true });
    const run = await db.validationRun.findFirstOrThrow({
      where: { datasetId, kind: "MANUAL" },
      include: { results: true },
    });
    expect(run).toMatchObject({ status: "COMPLETED", datasetVersion: "1.2.0", validatorVersion: "manual" });
    expect(run.results).toEqual([expect.objectContaining({ checkKey: "manual_finding", outcome: "WARN", message: note })]);
    expect(await audits(datasetId)).toContain("dataset.manual_finding");

    const pub = await getPublishedDataset(datasetSlug);
    expect(pub?.findings.map((f) => f.results[0]?.message)).toContain(note);
    // A manual finding is not an automated run: the report's latest run stays empty.
    expect(pub?.validationRuns).toEqual([]);
  });
});

describe("data validated", () => {
  async function completedRun(
    version: string,
    results: { checkKey: string; severity: "REQUIRED" | "OPTIONAL"; outcome: "PASS" | "FAIL" }[],
  ) {
    return db.validationRun.create({
      data: {
        datasetId,
        datasetVersion: version,
        status: "COMPLETED",
        validatorVersion: "test",
        finishedAt: new Date(),
        summary: {},
        results: { create: results.map((r) => ({ ...r, message: "test" })) },
      },
    });
  }
  const set = () => setVerificationLevel(editor, datasetId, { level: "DATA_VALIDATED", rationale: "Checked against the validation run." });

  it("needs a completed run on the current version, no required failure and a file actually read", async () => {
    expect(await set()).toEqual({ ok: false, errors: { level: "needsValidationRun" } });

    await completedRun("1.1.0", [{ checkKey: "file_readability", severity: "REQUIRED", outcome: "PASS" }]);
    expect(await set()).toEqual({ ok: false, errors: { level: "needsValidationRun" } });

    await completedRun("1.2.0", [
      { checkKey: "file_readability", severity: "REQUIRED", outcome: "PASS" },
      { checkKey: "license_information", severity: "REQUIRED", outcome: "FAIL" },
    ]);
    expect(await set()).toEqual({ ok: false, errors: { level: "requiredChecksFailed" } });

    await completedRun("1.2.0", [{ checkKey: "metadata_completeness", severity: "REQUIRED", outcome: "PASS" }]);
    expect(await set()).toEqual({ ok: false, errors: { level: "noDataChecked" } });

    const good = await completedRun("1.2.0", [
      { checkKey: "file_readability", severity: "REQUIRED", outcome: "PASS" },
      { checkKey: "missing_values", severity: "OPTIONAL", outcome: "FAIL" },
    ]);
    // An optional failure does not block (§8.3).
    expect(await set()).toEqual({ ok: true });
    expect(await db.verificationRecord.findFirst({ where: { datasetId, level: "DATA_VALIDATED" } })).toMatchObject({
      validationRunId: good.id,
    });

    const pub = await getPublishedDataset(datasetSlug);
    expect(pub?.validationRuns[0]?.id).toBe(good.id);
  });
});
