import "server-only";
import { randomUUID } from "node:crypto";
import { IMAGE_MAX_BYTES } from "@/lib/images";
import { can, type Actor } from "@/server/authz/policy";
import { db, type Tx } from "@/server/db";
import { recordAudit } from "@/server/lib/audit";
import { toFeaturedWebp } from "@/server/lib/image-processing";
import { getObject, isStorageConfigured, putObject } from "@/server/lib/storage";
import { publishedDatasetWhere } from "@/server/modules/catalogue/published";
import { editableOwn, fail, isUuid, type Result } from "@/server/modules/contributions/service";
import { isEditable } from "@/server/modules/contributions/state";
import { discardImage } from "./cleanup";

/**
 * Featured images. A contributor proposes one with a submission (reviewed with
 * it), editors set a published dataset's, administrators set a category's.
 * The upload is re-encoded here and the original is never stored. Error codes
 * are keys under Submit.errors.
 */

export const IMAGE_UPLOADS_PER_DAY = 50;
const DAY_MS = 24 * 60 * 60 * 1000;

/** A new image (a File) or null to remove the current one. */
export type ImageInput = Blob | null;

async function store(input: Blob): Promise<{ ok: true; key: string } | { ok: false; code: string }> {
  if (!isStorageConfigured()) return { ok: false, code: "storageUnavailable" };
  if (input.size > IMAGE_MAX_BYTES) return { ok: false, code: "image_too_large" };
  const webp = await toFeaturedWebp(new Uint8Array(await input.arrayBuffer()));
  if (!webp) return { ok: false, code: "image_invalid" };
  const key = `images/${randomUUID()}.webp`;
  await putObject(key, webp, "image/webp");
  return { ok: true, key };
}

/**
 * Store the new image (if any), point the record at it with its audit row, and
 * drop whichever object ended up unused. `write` returns false when the record
 * changed underneath us.
 */
async function replace(
  input: ImageInput,
  previous: string | null,
  write: (tx: Tx, key: string | null) => Promise<boolean>,
): Promise<Result> {
  let key: string | null = null;
  if (input) {
    const stored = await store(input);
    if (!stored.ok) return fail(stored.code);
    key = stored.key;
  } else if (!previous) return { ok: true };

  let saved = false;
  try {
    saved = await db.$transaction((tx) => write(tx, key));
  } finally {
    if (!saved) await discardImage(key);
  }
  if (!saved) return fail("conflict");
  await discardImage(previous);
  return { ok: true };
}

export async function setSubmissionImage(actor: Actor, id: string, input: ImageInput): Promise<Result> {
  const own = await editableOwn(actor, id);
  if (!own || !actor) return fail("notFound");
  if (!isEditable(own.status)) return fail("notEditable");
  if (own.type === "GOVERNMENT_SOURCE") return fail("wrongType");
  if (input) {
    const today = await db.auditLog.count({
      where: { actorId: actor.userId, action: "submission.image", createdAt: { gte: new Date(Date.now() - DAY_MS) } },
    });
    if (today >= IMAGE_UPLOADS_PER_DAY) return fail("rateLimited");
  }
  const current = await db.submission.findUnique({ where: { id: own.id }, select: { imageKey: true } });
  return replace(input, current?.imageKey ?? null, async (tx, imageKey) => {
    const updated = await tx.submission.updateMany({
      where: { id: own.id, status: own.status, imageKey: current?.imageKey ?? null },
      data: { imageKey },
    });
    if (updated.count !== 1) return false;
    await recordAudit(tx, {
      actorId: actor.userId,
      action: imageKey ? "submission.image" : "submission.image_removed",
      entityType: "submission",
      entityId: own.id,
    });
    return true;
  });
}

export async function setDatasetImage(actor: Actor, id: string, input: ImageInput): Promise<Result> {
  if (!actor || !can(actor, "dataset.edit") || !isUuid(id)) return fail("notFound");
  const current = await db.dataset.findUnique({ where: { id }, select: { imageKey: true } });
  if (!current) return fail("notFound");
  return replace(input, current.imageKey, async (tx, imageKey) => {
    const updated = await tx.dataset.updateMany({ where: { id, imageKey: current.imageKey }, data: { imageKey } });
    if (updated.count !== 1) return false;
    await recordAudit(tx, {
      actorId: actor.userId,
      action: imageKey ? "dataset.image" : "dataset.image_removed",
      entityType: "dataset",
      entityId: id,
      before: { imageKey: current.imageKey },
      after: { imageKey },
    });
    return true;
  });
}

export async function setCategoryImage(actor: Actor, id: string, input: ImageInput): Promise<Result> {
  if (!actor || !can(actor, "category.manage") || !isUuid(id)) return fail("notFound");
  const current = await db.category.findFirst({ where: { id, parentId: null }, select: { imageKey: true } });
  if (!current) return fail("notFound");
  return replace(input, current.imageKey, async (tx, imageKey) => {
    const updated = await tx.category.updateMany({ where: { id, imageKey: current.imageKey }, data: { imageKey } });
    if (updated.count !== 1) return false;
    await recordAudit(tx, {
      actorId: actor.userId,
      action: imageKey ? "category.image" : "category.image_removed",
      entityType: "category",
      entityId: id,
      before: { imageKey: current.imageKey },
      after: { imageKey },
    });
    return true;
  });
}

/** Top-level categories: the ones every dataset belongs to, and so the ones whose image can show. */
export async function listCategoryImages(actor: Actor) {
  if (!actor || !can(actor, "category.manage")) return [];
  return db.category.findMany({
    where: { parentId: null },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    select: { id: true, name: true, isActive: true, imageKey: true },
  });
}

const IMAGE_NAME = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\.webp$/;

/**
 * An image for the serving route, or null (unknown and not-allowed alike).
 * Public only while a published dataset or active category uses it; otherwise
 * the viewer must be able to see the record that holds it.
 */
export async function readImage(name: string, getViewer: () => Promise<Actor>) {
  if (!IMAGE_NAME.test(name) || !isStorageConfigured()) return null;
  const key = `images/${name}`;
  const [dataset, category] = await Promise.all([
    db.dataset.findFirst({ where: { ...publishedDatasetWhere, imageKey: key }, select: { id: true } }),
    db.category.findFirst({ where: { imageKey: key, isActive: true }, select: { id: true } }),
  ]);
  const isPublic = Boolean(dataset ?? category);
  if (!isPublic && !(await canSeePrivate(await getViewer(), key))) return null;
  const bytes = await getObject(key);
  return bytes ? { bytes, isPublic } : null;
}

async function canSeePrivate(actor: Actor, key: string): Promise<boolean> {
  if (!actor || actor.banned) return false;
  const submission = await db.submission.findFirst({ where: { imageKey: key }, select: { submitterId: true, status: true } });
  if (submission) {
    if (submission.submitterId === actor.userId) return true;
    // Drafts are the contributor's private work: staff cannot see them either.
    return submission.status !== "DRAFT" && can(actor, "submission.review");
  }
  if (await db.dataset.count({ where: { imageKey: key } })) return can(actor, "dataset.edit");
  return (await db.category.count({ where: { imageKey: key } })) > 0 && can(actor, "category.manage");
}
