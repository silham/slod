import { apiRoute, paged, parseQuery, readOnly } from "@/server/api/http";
import { datasetSummary } from "@/server/api/dto";
import { datasetQueryShape, linkQuery, toDiscoveryQuery } from "@/server/api/params";
import { searchDatasets } from "@/server/modules/discovery/search";

/** GET /api/v1/datasets — published datasets, filtered, sorted and paginated like /datasets. */
export const GET = apiRoute(async (request) => {
  const input = parseQuery(request, datasetQueryShape);
  const result = await searchDatasets(toDiscoveryQuery(input));
  return { data: result.items.map(datasetSummary), ...paged("/datasets", linkQuery(input), result.page, result.pageSize, result.total) };
});

export const { POST, PUT, PATCH, DELETE } = readOnly;
