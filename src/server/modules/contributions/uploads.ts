import "server-only";
import { randomUUID } from "node:crypto";
import type { Actor } from "@/server/authz/policy";
import { db } from "@/server/db";
import { enqueueJob } from "@/server/lib/jobs";
import {
  allowedExtension,
  deleteObject,
  headObject,
  isStorageConfigured,
  presignPut,
  quarantineKey,
  uploadLimits,
} from "@/server/lib/storage";
import { editableOwn, fail, isUuid, type Result } from "./service";
import { isEditable } from "./state";

/**
 * Direct uploads (spec §7.1 B, §17): request a presigned PUT, upload from the
 * browser to quarantine, confirm, then the worker validates. Error codes are
 * keys under Submit.errors.
 */

export const UPLOAD_LIMITS = { filesPerDay: 50 } as const;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Display-safe original name: no path, no control characters, bounded length. */
export function cleanFileName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? "";
  const cleaned = base.replace(/[\u0000-\u001f\u007f]/g, "").trim();
  return cleaned.slice(-255) || "file";
}

async function ownUploadSubmission(actor: Actor, submissionId: string) {
  const s = await editableOwn(actor, submissionId);
  if (!s || !actor) return { ok: false as const, error: fail("notFound") };
  if (!isEditable(s.status)) return { ok: false as const, error: fail("notEditable") };
  if (s.type !== "DIRECT_UPLOAD") return { ok: false as const, error: fail("wrongType") };
  return { ok: true as const, submission: s, actor };
}

export async function requestUpload(
  actor: Actor,
  submissionId: string,
  input: { name: unknown; size: unknown },
): Promise<Result<{ fileId: string; url: string; headers: Record<string, string>; expiresInSeconds: number }>> {
  const own = await ownUploadSubmission(actor, submissionId);
  if (!own.ok) return own.error;
  if (!isStorageConfigured()) return fail("storageUnavailable");

  const name = typeof input.name === "string" ? cleanFileName(input.name) : "";
  const size = typeof input.size === "number" && Number.isSafeInteger(input.size) ? input.size : -1;
  const ext = allowedExtension(name);
  const limits = uploadLimits();
  if (!ext) return fail("file_type_not_allowed");
  if (size <= 0 || size > limits.maxBytes) return fail("file_too_large");

  const [active, today] = await Promise.all([
    db.submissionFile.count({ where: { submissionId, status: { not: "REJECTED" } } }),
    db.submissionFile.count({
      where: { submission: { submitterId: own.actor.userId }, createdAt: { gte: new Date(Date.now() - DAY_MS) } },
    }),
  ]);
  if (active >= limits.maxFilesPerSubmission) return fail("tooManyFiles");
  if (today >= UPLOAD_LIMITS.filesPerDay) return fail("rateLimited");

  const fileId = randomUUID();
  const storageKey = quarantineKey(submissionId, fileId, ext);
  await db.submissionFile.create({
    data: { id: fileId, submissionId, originalName: name, storageKey, byteSize: BigInt(size), status: "PENDING_UPLOAD" },
  });
  const signed = await presignPut(storageKey, size);
  return { ok: true, fileId, url: signed.url, headers: signed.headers, expiresInSeconds: signed.expiresInSeconds };
}

/**
 * The browser reports the PUT finished. Verify the object exists with the
 * declared size (presigned PUTs cannot bound size), then queue validation.
 */
export async function completeUpload(actor: Actor, submissionId: string, fileId: string): Promise<Result> {
  const own = await ownUploadSubmission(actor, submissionId);
  if (!own.ok) return own.error;
  if (!isUuid(fileId)) return fail("notFound");
  const file = await db.submissionFile.findFirst({
    where: { id: fileId, submissionId, status: "PENDING_UPLOAD" },
    select: { id: true, storageKey: true, byteSize: true },
  });
  if (!file) return fail("notFound");

  const object = await headObject(file.storageKey);
  const reject = async (code: string) => {
    if (object) await deleteObject(file.storageKey);
    await db.submissionFile.update({ where: { id: file.id }, data: { status: "REJECTED", rejectionReason: code } });
    return fail(code);
  };
  if (!object) return reject("upload_missing");
  if (object.size > uploadLimits().maxBytes) return reject("file_too_large");
  if (object.size !== Number(file.byteSize)) return reject("upload_size_mismatch");

  await db.$transaction(async (tx) => {
    const moved = await tx.submissionFile.updateMany({
      where: { id: file.id, status: "PENDING_UPLOAD" },
      data: { status: "QUARANTINED" },
    });
    if (moved.count === 1) await enqueueJob(tx, "file.validate", { fileId: file.id, submissionId }, { maxAttempts: 5 });
  });
  return { ok: true };
}

export async function removeFile(actor: Actor, submissionId: string, fileId: string): Promise<Result> {
  const own = await ownUploadSubmission(actor, submissionId);
  if (!own.ok) return own.error;
  if (!isUuid(fileId)) return fail("notFound");
  const file = await db.submissionFile.findFirst({ where: { id: fileId, submissionId }, select: { id: true, storageKey: true } });
  if (!file) return fail("notFound");
  await db.submissionFile.delete({ where: { id: file.id } });
  // Best effort: an orphaned object is harmless (never referenced, quarantine is not public).
  if (isStorageConfigured()) await deleteObject(file.storageKey).catch(() => undefined);
  return { ok: true };
}
