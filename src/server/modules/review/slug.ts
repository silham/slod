import type { Tx } from "@/server/db";

export function slugify(text: string, max = 80): string {
  return (
    text
      .normalize("NFKD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, max)
      .replace(/-+$/g, "") || "dataset"
  );
}

/** A dataset slug never used before. Archived datasets keep theirs, so slugs are never reused. */
export async function uniqueDatasetSlug(tx: Tx, title: string): Promise<string> {
  const base = slugify(title);
  for (let n = 1; n <= 50; n++) {
    const slug = n === 1 ? base : `${base}-${n}`;
    if (!(await tx.dataset.findUnique({ where: { slug }, select: { id: true } }))) return slug;
  }
  throw new Error("Could not allocate a dataset slug");
}

/** A source slug never used before. */
export async function uniqueSourceSlug(tx: Tx, name: string, acronym?: string | null): Promise<string> {
  const base = slugify(acronym && acronym.length >= 2 ? `${acronym} ${name}` : name, 60);
  for (let n = 1; n <= 50; n++) {
    const slug = n === 1 ? base : `${base}-${n}`;
    if (!(await tx.source.findUnique({ where: { slug }, select: { id: true } }))) return slug;
  }
  throw new Error("Could not allocate a source slug");
}
