import { apiRoute, DEFAULT_PAGE_SIZE, paged, pagination, parseQuery, readOnly } from "@/server/api/http";
import { contributor } from "@/server/api/dto";
import { listContributorsPage } from "@/server/api/queries";

/** GET /api/v1/contributors — public contributor profiles with at least one published dataset. */
export const GET = apiRoute(async (request) => {
  const { page = 1, pageSize = DEFAULT_PAGE_SIZE } = parseQuery(request, pagination);
  const { total, items } = await listContributorsPage(page, pageSize);
  return { data: items.map(contributor), ...paged("/contributors", {}, page, pageSize, total) };
});

export const { POST, PUT, PATCH, DELETE } = readOnly;
