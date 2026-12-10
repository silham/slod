import { NextResponse, type NextRequest } from "next/server";

/** /api/docs — the human-readable API documentation lives at /developers. */
export function GET(request: NextRequest) {
  return NextResponse.redirect(new URL("/developers", request.url), 308);
}
