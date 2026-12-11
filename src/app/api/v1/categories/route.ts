import { apiRoute, parseQuery, readOnly } from "@/server/api/http";
import { category } from "@/server/api/dto";
import { listCategories } from "@/server/modules/catalogue/queries";

/** GET /api/v1/categories — the category tree with published dataset counts. */
export const GET = apiRoute(async (request) => {
  parseQuery(request, {});
  return { data: (await listCategories()).map(category) };
});

export const { POST, PUT, PATCH, DELETE } = readOnly;
