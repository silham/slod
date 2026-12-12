import "server-only";
import { after, NextResponse, type NextRequest } from "next/server";
import type { Actor } from "@/server/authz/policy";
import { authenticateApiToken, touchApiToken } from "@/server/modules/api-tokens/service";
import { parseAuthorization } from "@/server/modules/api-tokens/token";
import { incrementUsage } from "@/server/modules/usage/counters";
import { ApiError, errorResponse, NO_CORS_HEADERS, type Body } from "./http";
import { API_WINDOW_MS, apiLimit, apiWriteLimit, clientKey, rateLimiter } from "./rate-limit";

/**
 * Wrapper for the token-authenticated (submission) endpoints. In order:
 * IP rate limit → bearer token → write gate → per-token write limit → handler.
 * Responses are never cached and never carry CORS headers: tokens are for
 * scripts and servers, so a web page must not be able to use one.
 */

export type Reply = { status: 200 | 201 | 202; body: Body; location?: string } | { status: 204 };

export type AuthContext<P> = { actor: NonNullable<Actor>; tokenId: string; params: P };

const CHALLENGE = 'Bearer realm="SLOD API"';

type Limit = { limit: number; remaining: number; resetAt: number };
const rateHeaders = (l: Limit) => ({
  "RateLimit-Limit": String(l.limit),
  "RateLimit-Remaining": String(l.remaining),
  "RateLimit-Reset": String(Math.max(0, Math.ceil((l.resetAt - Date.now()) / 1000))),
});

/** Run after the response when there is a request scope; inline otherwise (tests). Never fails the request. */
async function afterResponse(work: () => Promise<unknown>): Promise<void> {
  const safe = () => work().catch(() => {});
  try {
    after(safe);
  } catch {
    await safe();
  }
}

/** Count the request, as the public routes do: only inside a request scope, never failing it. */
function countRequest() {
  try {
    after(() => incrementUsage("API_REQUEST", null).catch(() => {}));
  } catch {
    // Outside a request scope (tests): nothing to count.
  }
}

export function authedRoute<P extends Record<string, string> = Record<string, never>>(
  options: { write: boolean },
  handler: (request: NextRequest, ctx: AuthContext<P>) => Promise<Reply>,
) {
  const fail = (error: ApiError, extra: Record<string, string> = {}) => errorResponse(error, extra, { cors: false });

  return async (request: NextRequest, routeCtx: { params: Promise<P> }): Promise<NextResponse> => {
    // 1. Per-IP limit, in its own key space so it never uses up the public read budget.
    const ip = await rateLimiter().hit(`auth:${clientKey(request.headers)}`, apiLimit(), API_WINDOW_MS);
    let headers: Record<string, string> = rateHeaders(ip);
    if (!ip.ok) return tooMany(ip, headers);

    // 2. Bearer token.
    const parsed = parseAuthorization(request.headers.get("authorization"));
    if (parsed.kind === "missing") {
      return fail(new ApiError(401, "unauthorized", "Send your personal access token as: Authorization: Bearer <token>."), {
        ...headers,
        "WWW-Authenticate": CHALLENGE,
      });
    }
    if (parsed.kind === "malformed") {
      return fail(new ApiError(401, "unauthorized", "The Authorization header is not a valid SLOD token."), {
        ...headers,
        "WWW-Authenticate": `${CHALLENGE}, error="invalid_token"`,
      });
    }

    // 3. Who it is. One generic message for unknown, revoked and expired: no oracle for guessing.
    const auth = await authenticateApiToken(parsed.token);
    if (!auth.ok) {
      if (auth.reason === "suspended") return fail(new ApiError(403, "forbidden", "This account is suspended."), headers);
      return fail(new ApiError(401, "unauthorized", "The token is invalid, expired or revoked."), {
        ...headers,
        "WWW-Authenticate": `${CHALLENGE}, error="invalid_token"`,
      });
    }

    // 4. Writes need a verified email. Checked here so the services' own refusal (a "not found") never reaches the client.
    if (options.write) {
      if (!auth.actor.emailVerified) return fail(new ApiError(403, "forbidden", "Verify your email address to submit datasets."), headers);

      // 5. Per-token limit on writes only, so polling for status cannot use it up.
      const token = await rateLimiter().hit(`pat:${auth.tokenId}`, apiWriteLimit(), API_WINDOW_MS);
      headers = rateHeaders(token);
      if (!token.ok) return tooMany(token, headers);
    }

    // 6. Bookkeeping after the response.
    countRequest();
    await afterResponse(() => touchApiToken(auth.tokenId));

    // 7. The handler.
    try {
      const params = await routeCtx.params;
      const reply = await handler(request, { actor: auth.actor, tokenId: auth.tokenId, params });
      const base = { ...NO_CORS_HEADERS, ...headers, "Cache-Control": "no-store" };
      if (reply.status === 204) return new NextResponse(null, { status: 204, headers: base });
      return NextResponse.json(reply.body, {
        status: reply.status,
        headers: reply.location ? { ...base, Location: reply.location } : base,
      });
    } catch (err) {
      if (err instanceof ApiError) return fail(err, headers);
      console.error("[api] unexpected error", err);
      return fail(new ApiError(500, "internal_error", "Something went wrong. Try again later."), headers);
    }
  };

  function tooMany(limit: Limit, headers: Record<string, string>) {
    return fail(new ApiError(429, "rate_limited", `Too many requests. The limit is ${limit.limit} per minute.`), {
      ...headers,
      "Retry-After": headers["RateLimit-Reset"]!,
    });
  }
}
