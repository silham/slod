import { ApiError, apiRoute, paged, parseQuery, readOnly } from "@/server/api/http";
import { datasetSummary } from "@/server/api/dto";
import { datasetQueryShape, linkQuery, toDiscoveryQuery } from "@/server/api/params";
import { searchDatasets } from "@/server/modules/discovery/search";

/** GET /api/v1/search?q= — ranked full-text search over published datasets; accepts the dataset filters too. */
export const GET = apiRoute(async (request) => {
  const input = parseQuery(request, datasetQueryShape);
  if (!input.q) {
    throw new ApiError(400, "invalid_parameter", "Some query parameters are not valid.", [
      { parameter: "q", message: "A search query is required." },
    ]);
  }
  const result = await searchDatasets(toDiscoveryQuery(input));
  return { data: result.items.map(datasetSummary), ...paged("/search", linkQuery(input), result.page, result.pageSize, result.total) };
});

export const { POST, PUT, PATCH, DELETE } = readOnly;
