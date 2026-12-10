import { apiRoute, DEFAULT_PAGE_SIZE, paged, pagination, parseQuery, readOnly } from "@/server/api/http";
import { sourceSummary } from "@/server/api/dto";
import { listSources } from "@/server/modules/catalogue/queries";

/** GET /api/v1/sources — public source institutions, by name. */
export const GET = apiRoute(async (request) => {
  const { page = 1, pageSize = DEFAULT_PAGE_SIZE } = parseQuery(request, pagination);
  const all = await listSources();
  const items = all.slice((page - 1) * pageSize, page * pageSize);
  return { data: items.map(sourceSummary), ...paged("/sources", {}, page, pageSize, all.length) };
});

export const { POST, PUT, PATCH, DELETE } = readOnly;
