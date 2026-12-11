import { apiRoute, notFound, parseQuery, readOnly } from "@/server/api/http";
import { datasetVersions } from "@/server/api/dto";
import { isSlug } from "@/server/api/params";
import { getPublishedDataset } from "@/server/modules/catalogue/queries";

/** GET /api/v1/datasets/{slug}/versions — the dataset's release history, newest first. */
export const GET = apiRoute(async (request, ctx: RouteContext<"/api/v1/datasets/[slug]/versions">) => {
  parseQuery(request, {});
  const { slug } = await ctx.params;
  const dataset = isSlug(slug) ? await getPublishedDataset(slug) : null;
  if (!dataset) throw notFound("dataset");
  return { data: datasetVersions(dataset) };
});

export const { POST, PUT, PATCH, DELETE } = readOnly;
