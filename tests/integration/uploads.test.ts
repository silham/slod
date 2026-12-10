import { AwsClient } from "aws4fetch";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Actor } from "@/server/authz/policy";
import { db } from "@/server/db";
import { headObject, isStorageConfigured, UPLOAD_CONTENT_TYPE } from "@/server/lib/storage";
import { createSubmission, saveDatasetDraft, submitSubmission } from "@/server/modules/contributions/service";
import { cleanFileName, completeUpload, removeFile, requestUpload } from "@/server/modules/contributions/uploads";

/**
 * Direct uploads against real S3-compatible storage (compose `s3` service
 * locally, a gateway container in CI): presigned PUT, completion checks,
 * job enqueueing, ownership. Needs S3_* in the environment and the bucket
 * created with `pnpm storage:init`.
 */

const TAG = `it-upload-${Date.now()}`;
const CSV = "district,year\nColombo,2012\nGalle,2012\n";

let alice: NonNullable<Actor>;
let bob: NonNullable<Actor>;
let submissionId: string;
let categoryId: string;

async function makeUser(key: string): Promise<NonNullable<Actor>> {
  const user = await db.user.create({
    data: {
      name: `${TAG} ${key}`,
      email: `${TAG}-${key}@example.test`,
      emailVerified: true,
      profile: { create: { username: `${TAG}-${key}`, displayName: `${TAG} ${key}` } },
    },
  });
  return { userId: user.id, role: "contributor", emailVerified: true, banned: false };
}

async function put(url: string, body: string, contentType = UPLOAD_CONTENT_TYPE) {
  return fetch(url, { method: "PUT", headers: { "Content-Type": contentType }, body });
}

/** Write an object with the store's own credentials, bypassing the presigned URL. */
async function putDirect(key: string, body: string) {
  const client = new AwsClient({
    accessKeyId: process.env.S3_ACCESS_KEY_ID!,
    secretAccessKey: process.env.S3_SECRET_ACCESS_KEY!,
    service: "s3",
    region: process.env.S3_REGION || "auto",
  });
  const base = process.env.S3_ENDPOINT!.replace(/\/+$/, "");
  return client.fetch(`${base}/${process.env.S3_BUCKET}/${key}`, { method: "PUT", body });
}

const requested = (r: Awaited<ReturnType<typeof requestUpload>>) => {
  if (!r.ok) throw new Error(`requestUpload failed: ${JSON.stringify(r.errors)}`);
  return r;
};

// Skipped locally without an S3 gateway; in CI a skip would hide a broken setup.
if (process.env.CI && !isStorageConfigured()) {
  throw new Error("Upload tests need S3_* settings in CI (start the gateway and run pnpm storage:init).");
}

describe.skipIf(!isStorageConfigured())("direct uploads", () => {
  beforeAll(async () => {
    [alice, bob] = await Promise.all([makeUser("alice"), makeUser("bob")]);
    const created = await createSubmission(alice, "DIRECT_UPLOAD");
    if (!created.ok) throw new Error("could not create submission");
    submissionId = created.id;
    const category = await db.category.findFirst({ where: { parentId: null, isActive: true }, select: { id: true } });
    if (!category) throw new Error("Expected seeded categories.");
    categoryId = category.id;
  });

  afterAll(async () => {
    const userIds = [alice, bob].filter(Boolean).map((u) => u.userId);
    await db.job.deleteMany({ where: { type: "file.validate", payload: { path: ["submissionId"], equals: submissionId } } });
    await db.auditLog.deleteMany({ where: { actorId: { in: userIds } } });
    await db.submission.deleteMany({ where: { submitterId: { in: userIds } } });
    await db.user.deleteMany({ where: { id: { in: userIds } } });
    await db.$disconnect();
  });

  it("rejects unsupported types, oversize files, other users and other submission types before signing", async () => {
    expect(await requestUpload(alice, submissionId, { name: "tool.exe", size: 10 })).toEqual({
      ok: false,
      errors: { _form: "file_type_not_allowed" },
    });
    expect(await requestUpload(alice, submissionId, { name: "data.csv.exe", size: 10 })).toMatchObject({ ok: false });
    expect(await requestUpload(alice, submissionId, { name: "big.csv", size: 10 * 1024 * 1024 * 1024 })).toEqual({
      ok: false,
      errors: { _form: "file_too_large" },
    });
    expect(await requestUpload(alice, submissionId, { name: "empty.csv", size: 0 })).toMatchObject({ ok: false });
    expect(await requestUpload(bob, submissionId, { name: "data.csv", size: 10 })).toEqual({ ok: false, errors: { _form: "notFound" } });
    expect(await requestUpload(null, submissionId, { name: "data.csv", size: 10 })).toEqual({ ok: false, errors: { _form: "notFound" } });

    const repo = await createSubmission(alice, "EXTERNAL_REPOSITORY");
    if (!repo.ok) throw new Error("setup");
    expect(await requestUpload(alice, repo.id, { name: "data.csv", size: 10 })).toEqual({ ok: false, errors: { _form: "wrongType" } });
  });

  it("uploads with a presigned PUT, then quarantines and queues validation", async () => {
    const r = requested(await requestUpload(alice, submissionId, { name: "../../Rainfall.CSV", size: CSV.length }));
    const row = await db.submissionFile.findUniqueOrThrow({ where: { id: r.fileId } });
    expect(row.originalName).toBe("Rainfall.CSV");
    expect(row.storageKey).toBe(`quarantine/${submissionId}/${r.fileId}.csv`); // nothing from the client name
    expect(row.status).toBe("PENDING_UPLOAD");

    expect((await put(r.url, CSV, "text/html")).status).toBe(403); // the signature pins Content-Type
    expect((await put(r.url, CSV + "extra")).status).toBe(403); // ...and the declared size
    expect((await put(r.url, CSV)).status).toBe(200);
    expect(await headObject(row.storageKey)).toEqual({ size: CSV.length });

    expect(await completeUpload(bob, submissionId, r.fileId)).toEqual({ ok: false, errors: { _form: "notFound" } });
    expect(await completeUpload(alice, submissionId, r.fileId)).toEqual({ ok: true });
    expect((await db.submissionFile.findUniqueOrThrow({ where: { id: r.fileId } })).status).toBe("QUARANTINED");
    const jobs = await db.job.findMany({ where: { type: "file.validate", payload: { path: ["fileId"], equals: r.fileId } } });
    expect(jobs).toHaveLength(1);
    expect(jobs[0].payload).toEqual({ fileId: r.fileId, submissionId });

    // Completing twice does not queue a second validation.
    expect(await completeUpload(alice, submissionId, r.fileId)).toEqual({ ok: false, errors: { _form: "notFound" } });
  });

  it("rejects and deletes an object whose size differs from the declared size", async () => {
    const r = requested(await requestUpload(alice, submissionId, { name: "short.csv", size: 5 }));
    expect((await put(r.url, CSV)).status).toBe(403); // refused by the store
    // A store that ignored the signed length would keep the object: the completion check catches it.
    const key = (await db.submissionFile.findUniqueOrThrow({ where: { id: r.fileId } })).storageKey;
    expect((await putDirect(key, CSV)).status).toBe(200);
    expect(await completeUpload(alice, submissionId, r.fileId)).toEqual({ ok: false, errors: { _form: "upload_size_mismatch" } });
    const row = await db.submissionFile.findUniqueOrThrow({ where: { id: r.fileId } });
    expect(row.status).toBe("REJECTED");
    expect(row.rejectionReason).toBe("upload_size_mismatch");
    expect(await headObject(row.storageKey)).toBeNull();
  });

  it("rejects a completion when nothing was uploaded", async () => {
    const r = requested(await requestUpload(alice, submissionId, { name: "never.csv", size: 10 }));
    expect(await completeUpload(alice, submissionId, r.fileId)).toEqual({ ok: false, errors: { _form: "upload_missing" } });
  });

  it("submission needs an accepted file and no file still in checks", async () => {
    expect(
      await saveDatasetDraft(alice, submissionId, {
        title: `${TAG} Uploaded census extract`,
        summary: "District population counts from the 2012 census.",
        description: "District-level population counts transcribed from the 2012 census of population and housing.",
        categoryId,
        licenseId: "CC-BY-4.0",
        originalSourceNotApplicable: true,
      }),
    ).toEqual({ ok: true });
    expect(await submitSubmission(alice, submissionId)).toEqual({ ok: false, errors: { files: "filesStillProcessing" } });

    // Stand in for the worker accepting the quarantined file.
    await db.submissionFile.updateMany({ where: { submissionId, status: "QUARANTINED" }, data: { status: "ACCEPTED" } });
    await db.submissionFile.deleteMany({ where: { submissionId, status: "PENDING_UPLOAD" } });
    expect(await submitSubmission(alice, submissionId)).toEqual({ ok: true });
    // Submitted: no more files.
    expect(await requestUpload(alice, submissionId, { name: "late.csv", size: 10 })).toEqual({
      ok: false,
      errors: { _form: "notEditable" },
    });
  });

  it("only the owner can remove a file, and removal deletes the object", async () => {
    const created = await createSubmission(alice, "DIRECT_UPLOAD");
    if (!created.ok) throw new Error("setup");
    const r = requested(await requestUpload(alice, created.id, { name: "remove-me.csv", size: CSV.length }));
    expect((await put(r.url, CSV)).status).toBe(200);
    const key = (await db.submissionFile.findUniqueOrThrow({ where: { id: r.fileId } })).storageKey;

    expect(await removeFile(bob, created.id, r.fileId)).toEqual({ ok: false, errors: { _form: "notFound" } });
    expect(await removeFile(alice, created.id, r.fileId)).toEqual({ ok: true });
    expect(await db.submissionFile.findUnique({ where: { id: r.fileId } })).toBeNull();
    expect(await headObject(key)).toBeNull();
  });
});

describe("cleanFileName", () => {
  it("drops paths and control characters", () => {
    expect(cleanFileName("../../etc/passwd")).toBe("passwd");
    expect(cleanFileName("C:\\Users\\me\\data.csv")).toBe("data.csv");
    expect(cleanFileName("a\u0000b\u001f.csv")).toBe("ab.csv");
    expect(cleanFileName("")).toBe("file");
  });
});
