import { ApiError, errorResponse } from "@/server/api/http";

/** Unknown API paths answer with the JSON error envelope, not the HTML 404 page. */
async function unknown() {
  return errorResponse(new ApiError(404, "not_found", "There is no API endpoint at this path. See /api/v1/openapi.json."));
}

export const GET = unknown;
export const POST = unknown;
export const PUT = unknown;
export const PATCH = unknown;
export const DELETE = unknown;
