import { absoluteUrl } from "@/lib/site";
import { apiRoute, apiUrl, parseQuery, readOnly } from "@/server/api/http";
import { ENDPOINTS } from "@/server/api/openapi";

/** GET /api/v1 — where to start: the endpoints and their documentation. */
export const GET = apiRoute(async (request) => {
  parseQuery(request, {});
  return {
    data: {
      name: "SLOD public API",
      version: "1",
      documentation: absoluteUrl("/developers"),
      openapi: apiUrl("/openapi.json"),
      endpoints: ENDPOINTS.map((path) => apiUrl(path)),
    },
  };
});

export const { POST, PUT, PATCH, DELETE } = readOnly;
