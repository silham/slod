import { ApiError, apiRoute, readOnly } from "@/server/api/http";

/** GET /api/v1/collections — curated collections arrive in a later release; the path is reserved. */
export const GET = apiRoute(async () => {
  throw new ApiError(501, "not_implemented", "Collections are not available yet. They are planned for a later release.");
});

export const { POST, PUT, PATCH, DELETE } = readOnly;
