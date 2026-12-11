import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { db } from "@/server/db";
import { publicSourceWhere } from "@/server/modules/catalogue/published";
import { CATALOGUE_TAG } from "@/server/modules/catalogue/queries";

/** Public choices for submission forms (categories with subcategories, registry sources). */
export async function getSubmissionFormOptions() {
  "use cache";
  cacheLife("minutes");
  cacheTag(CATALOGUE_TAG);
  const [categories, sources] = await Promise.all([
    db.category.findMany({
      where: { isActive: true, parentId: null },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      select: {
        id: true,
        name: true,
        children: { where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true } },
      },
    }),
    db.source.findMany({ where: publicSourceWhere, orderBy: { name: "asc" }, select: { id: true, name: true, acronym: true } }),
  ]);
  return { categories, sources };
}
export type SubmissionFormOptions = Awaited<ReturnType<typeof getSubmissionFormOptions>>;
