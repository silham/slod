import { db } from "@/server/db";
import { publicContributorWhere, publicSourceWhere, publishedDatasetWhere } from "@/server/modules/catalogue/published";

/**
 * Fast existence checks for public record pages, used by Proxy so unknown or
 * archived records get a real HTTP 404. With Cache Components a page-level
 * notFound() at request time can only produce a 200 + noindex ("soft 404").
 *
 * The scopes mirror the page queries exactly. Only hits are memoised (briefly):
 * a miss is re-checked each time, so a dataset that was just approved or
 * restored is reachable at once. A just-archived one may pass here until its
 * hit expires; the page itself then renders not-found with noindex. On a
 * database error the check fails open and the page decides.
 */

export type RecordKind = "dataset" | "category" | "source" | "contributor";

const TTL_MS = 30_000;
const MAX_ENTRIES = 5_000;
const memo = new Map<string, { expires: number }>();

async function query(kind: RecordKind, key: string): Promise<boolean> {
  switch (kind) {
    case "dataset":
      return (await db.dataset.findFirst({ where: { ...publishedDatasetWhere, slug: key }, select: { id: true } })) !== null;
    case "category":
      return (await db.category.findFirst({ where: { slug: key, isActive: true }, select: { id: true } })) !== null;
    case "source":
      return (await db.source.findFirst({ where: { ...publicSourceWhere, slug: key }, select: { id: true } })) !== null;
    case "contributor":
      return (
        (await db.contributorProfile.findFirst({ where: { ...publicContributorWhere, username: key }, select: { id: true } })) !== null
      );
  }
}

export async function publicRecordExists(kind: RecordKind, key: string): Promise<boolean> {
  const memoKey = `${kind}:${key}`;
  const now = Date.now();
  const hit = memo.get(memoKey);
  if (hit && hit.expires > now) return true;
  try {
    const exists = await query(kind, key);
    if (exists) {
      if (memo.size >= MAX_ENTRIES) memo.clear();
      memo.set(memoKey, { expires: now + TTL_MS });
    } else memo.delete(memoKey);
    return exists;
  } catch (error) {
    console.error("publicRecordExists failed; letting the page decide", error);
    return true;
  }
}
