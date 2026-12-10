import { apiRoute, parseQuery, readOnly } from "@/server/api/http";
import { getApiStatistics } from "@/server/api/queries";

/** GET /api/v1/statistics — live catalogue counts over published records. */
export const GET = apiRoute(async (request) => {
  parseQuery(request, {});
  return { data: await getApiStatistics() };
});

export const { POST, PUT, PATCH, DELETE } = readOnly;
