import { apiRoute, notFound, parseQuery, readOnly } from "@/server/api/http";
import { sourceDetail } from "@/server/api/dto";
import { isSlug } from "@/server/api/params";
import { getSourceBySlug } from "@/server/modules/catalogue/queries";

/** GET /api/v1/sources/{slug} — a public source with its public publications. */
export const GET = apiRoute(async (request, ctx: RouteContext<"/api/v1/sources/[slug]">) => {
  parseQuery(request, {});
  const { slug } = await ctx.params;
  const source = isSlug(slug) ? await getSourceBySlug(slug) : null;
  if (!source) throw notFound("source");
  return { data: sourceDetail(source) };
});

export const { POST, PUT, PATCH, DELETE } = readOnly;
