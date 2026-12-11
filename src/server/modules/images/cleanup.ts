import "server-only";
import { db } from "@/server/db";
import { deleteObject, isStorageConfigured } from "@/server/lib/storage";

/**
 * Remove an image nothing points at any more. Call after the change that
 * dropped the reference has committed. Best effort: a failure leaves an
 * orphaned object, which is never served.
 */
export async function discardImage(key: string | null | undefined): Promise<void> {
  if (!key || !isStorageConfigured()) return;
  try {
    const where = { imageKey: key };
    const references = await Promise.all([db.dataset.count({ where }), db.category.count({ where }), db.submission.count({ where })]);
    if (references.every((n) => n === 0)) await deleteObject(key);
  } catch (err) {
    console.error(`Could not discard image ${key}`, err);
  }
}
