import { NextResponse } from "next/server";

/**
 * The database-free half of the API envelope (error codes, the error response,
 * JSON 405s), kept apart from `http.ts` so it can be imported and unit-tested
 * without a database connection.
 */

/** Every code the API can return; the OpenAPI document lists exactly these. */
export const ERROR_CODES = [
  "invalid_parameter",
  "invalid_body",
  "unauthorized",
  "forbidden",
  "not_found",
  "method_not_allowed",
  "conflict",
  "validation_failed",
  "rate_limited",
  "not_implemented",
  "unavailable",
  "internal_error",
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: ErrorCode,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
  }
}

export const notFound = (what = "record") => new ApiError(404, "not_found", `No published ${what} matches this path.`);

export const BASE_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Expose-Headers": "RateLimit-Limit, RateLimit-Remaining, RateLimit-Reset, Retry-After",
  "X-Content-Type-Options": "nosniff",
};

/**
 * Headers for authenticated routes: the same, minus CORS. Tokens are for scripts
 * and servers; a browser page must never be able to call these with one.
 */
export const NO_CORS_HEADERS = { "X-Content-Type-Options": "nosniff" };

export function errorResponse(error: ApiError, extra: Record<string, string> = {}, options: { cors?: boolean } = {}): NextResponse {
  const body = { error: { code: error.code, message: error.message, ...(error.details ? { details: error.details } : {}) } };
  const base = options.cors === false ? NO_CORS_HEADERS : BASE_HEADERS;
  return NextResponse.json(body, { status: error.status, headers: { ...base, "Cache-Control": "no-store", ...extra } });
}

/** Methods other than GET (and HEAD/OPTIONS, which Next answers) get the JSON envelope too. */
async function methodNotAllowed(): Promise<NextResponse> {
  return errorResponse(new ApiError(405, "method_not_allowed", "The API is read-only. Use GET."), { Allow: "GET, HEAD, OPTIONS" });
}
export const readOnly = { POST: methodNotAllowed, PUT: methodNotAllowed, PATCH: methodNotAllowed, DELETE: methodNotAllowed };

type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
const ALL_METHODS: readonly Method[] = ["GET", "POST", "PUT", "PATCH", "DELETE"];

/**
 * JSON 405 handlers for every method a route does not implement, so a route with
 * a few methods answers the rest in the API's envelope (Next would send an empty
 * body). Destructure the result: `export const { GET, PUT } = notAllowed(["POST"])`.
 */
export function notAllowed<A extends readonly Method[]>(allowed: A): { [M in Exclude<Method, A[number]>]: () => Promise<NextResponse> } {
  const allow = [...allowed, "OPTIONS"].join(", ");
  const handler = () =>
    Promise.resolve(
      errorResponse(
        new ApiError(405, "method_not_allowed", `This method is not supported here. Use ${allowed.join(", ")}.`),
        { Allow: allow },
        { cors: false },
      ),
    );
  const out: Record<string, () => Promise<NextResponse>> = {};
  for (const method of ALL_METHODS) if (!allowed.includes(method)) out[method] = handler;
  return out as { [M in Exclude<Method, A[number]>]: () => Promise<NextResponse> };
}
