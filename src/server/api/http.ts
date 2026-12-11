import "server-only";
import { after, NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { siteUrl } from "@/lib/site";
import { MAX_PAGE } from "@/server/modules/discovery/params";
import { incrementUsage } from "@/server/modules/usage/counters";
import { API_WINDOW_MS, apiLimit, clientKey, rateLimiter } from "./rate-limit";

/**
 * The public API's envelope (spec §14.2): every success is `{ data, meta?, links? }`
 * and every failure is `{ error: { code, message, details? } }` with a matching
 * HTTP status. Codes are stable; messages are for people.
 *
 * Responses carry per-client rate-limit headers, so they are never cached by
 * shared caches; the data layer underneath is cached ("use cache").
 */

export const API_BASE = "/api/v1";

export type ErrorCode = "invalid_parameter" | "not_found" | "method_not_allowed" | "rate_limited" | "not_implemented" | "internal_error";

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

export type Meta = { page: number; pageSize: number; total: number; pageCount: number };
export type Body = { data: unknown; meta?: Meta; links?: Record<string, string | null> };

const BASE_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Expose-Headers": "RateLimit-Limit, RateLimit-Remaining, RateLimit-Reset, Retry-After",
  "X-Content-Type-Options": "nosniff",
};

export function errorResponse(error: ApiError, extra: Record<string, string> = {}): NextResponse {
  const body = { error: { code: error.code, message: error.message, ...(error.details ? { details: error.details } : {}) } };
  return NextResponse.json(body, { status: error.status, headers: { ...BASE_HEADERS, "Cache-Control": "no-store", ...extra } });
}

function countRequest() {
  try {
    // After the response; a counter failure never fails a request. Not filtered for
    // bots: scripts (curl, python-requests) are the API's real clients.
    after(() => incrementUsage("API_REQUEST", null).catch(() => {}));
  } catch {
    // Outside a request scope (tests): nothing to count.
  }
}

/** Wrap a GET handler: rate limit, envelope, errors and headers. */
export function apiRoute<C>(handler: (request: NextRequest, ctx: C) => Promise<Body>) {
  return async (request: NextRequest, ctx: C): Promise<NextResponse> => {
    const limit = await rateLimiter().hit(clientKey(request.headers), apiLimit(), API_WINDOW_MS);
    const rateHeaders = {
      "RateLimit-Limit": String(limit.limit),
      "RateLimit-Remaining": String(limit.remaining),
      "RateLimit-Reset": String(Math.max(0, Math.ceil((limit.resetAt - Date.now()) / 1000))),
    };
    if (!limit.ok) {
      return errorResponse(new ApiError(429, "rate_limited", `Too many requests. The limit is ${limit.limit} per minute.`), {
        ...rateHeaders,
        "Retry-After": rateHeaders["RateLimit-Reset"],
      });
    }
    countRequest();
    try {
      const body = await handler(request, ctx);
      return NextResponse.json(body, { headers: { ...BASE_HEADERS, ...rateHeaders, "Cache-Control": "private, max-age=60" } });
    } catch (err) {
      if (err instanceof ApiError) return errorResponse(err, rateHeaders);
      console.error("[api] unexpected error", err);
      return errorResponse(new ApiError(500, "internal_error", "Something went wrong. Try again later."), rateHeaders);
    }
  };
}

/** Methods other than GET (and HEAD/OPTIONS, which Next answers) get the JSON envelope too. */
async function methodNotAllowed(): Promise<NextResponse> {
  return errorResponse(new ApiError(405, "method_not_allowed", "The API is read-only. Use GET."), { Allow: "GET, HEAD, OPTIONS" });
}
export const readOnly = { POST: methodNotAllowed, PUT: methodNotAllowed, PATCH: methodNotAllowed, DELETE: methodNotAllowed };

/**
 * Parse query parameters strictly: unknown, repeated or invalid parameters
 * are a 400 naming each problem, rather than being silently ignored.
 */
export function parseQuery<S extends z.ZodRawShape>(request: NextRequest, shape: S): z.infer<z.ZodObject<S>> {
  const params = request.nextUrl.searchParams;
  const details: { parameter: string; message: string }[] = [];
  const raw: Record<string, string> = {};
  for (const key of new Set(params.keys())) {
    if (!(key in shape)) details.push({ parameter: key, message: "Unknown parameter." });
    else if (params.getAll(key).length > 1) details.push({ parameter: key, message: "Give this parameter once." });
    else raw[key] = params.get(key)!;
  }
  const parsed = z.object(shape).safeParse(raw);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) details.push({ parameter: String(issue.path[0] ?? ""), message: issue.message });
  }
  if (details.length > 0 || !parsed.success) throw new ApiError(400, "invalid_parameter", "Some query parameters are not valid.", details);
  return parsed.data;
}

export const pagination = {
  page: z.coerce.number().int().min(1).max(MAX_PAGE).optional(),
  pageSize: z.coerce.number().int().min(1).max(100).optional(),
};
export const DEFAULT_PAGE_SIZE = 20;

/** Absolute API URL with the given query (undefined values dropped). */
export function apiUrl(path: string, query: Record<string, string | number | undefined> = {}): string {
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) if (v !== undefined && v !== "") params.set(k, String(v));
  const qs = params.toString();
  return `${siteUrl()}${API_BASE}${path}${qs ? `?${qs}` : ""}`;
}

/** Page metadata and self/next/prev links for a list response. */
export function paged(
  path: string,
  query: Record<string, string | number | undefined>,
  page: number,
  pageSize: number,
  total: number,
): { meta: Meta; links: Record<string, string | null> } {
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  // Pages past MAX_PAGE are refused, so the last link offered is MAX_PAGE; narrow with filters to reach the rest.
  const lastReachable = Math.min(pageCount, MAX_PAGE);
  const link = (p: number) =>
    apiUrl(path, { ...query, page: p === 1 ? undefined : p, pageSize: pageSize === DEFAULT_PAGE_SIZE ? undefined : pageSize });
  return {
    meta: { page, pageSize, total, pageCount },
    links: {
      self: link(page),
      next: page < lastReachable ? link(page + 1) : null,
      prev: page > 1 ? link(Math.min(page - 1, lastReachable)) : null,
    },
  };
}
