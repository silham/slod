import { NextResponse } from "next/server";
import { openApiDocument } from "@/server/api/openapi";

/** GET /api/v1/openapi.json — the OpenAPI 3.1 description of this API (not rate limited). */
export async function GET() {
  return NextResponse.json(openApiDocument(), {
    headers: { "Access-Control-Allow-Origin": "*", "Cache-Control": "public, max-age=3600" },
  });
}
