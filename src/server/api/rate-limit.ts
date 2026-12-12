import "server-only";
import { createHash } from "node:crypto";

/**
 * Rate limiting for the public API: a fixed window per client.
 *
 * Production uses Upstash Redis (its REST API, so no extra dependency) when
 * UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN are set. Without them
 * the limit is kept in this process's memory: correct for one server and for
 * development, but each serverless instance then counts separately, so a
 * production start without Upstash logs a warning once.
 *
 * The client key is a salted hash of the IP address: no address is stored or
 * sent to Upstash, and keys expire with their window.
 */

export type LimitResult = { ok: boolean; limit: number; remaining: number; resetAt: number };

export interface RateLimiter {
  hit(key: string, limit: number, windowMs: number): Promise<LimitResult>;
}

export const API_WINDOW_MS = 60_000;

export function apiLimit(): number {
  const n = Number(process.env.API_RATE_LIMIT_PER_MINUTE);
  return Number.isInteger(n) && n > 0 ? n : 60;
}

/** Write requests allowed per token per minute (submission API). */
export function apiWriteLimit(): number {
  const n = Number(process.env.API_WRITE_RATE_LIMIT_PER_MINUTE);
  return Number.isInteger(n) && n > 0 ? n : 30;
}

function windowOf(windowMs: number, now: number) {
  const index = Math.floor(now / windowMs);
  return { index, resetAt: (index + 1) * windowMs };
}

export class MemoryRateLimiter implements RateLimiter {
  private counts = new Map<string, { count: number; resetAt: number }>();
  private window = -1;

  constructor(private now: () => number = Date.now) {}

  async hit(key: string, limit: number, windowMs: number): Promise<LimitResult> {
    const now = this.now();
    const { index, resetAt } = windowOf(windowMs, now);
    const slot = `${key}:${index}`;
    // Drop finished windows as soon as a new one starts, so keys are held for minutes at most.
    if (index !== this.window) {
      for (const [k, v] of this.counts) if (v.resetAt <= now) this.counts.delete(k);
      this.window = index;
    }
    const entry = this.counts.get(slot) ?? { count: 0, resetAt };
    entry.count += 1;
    this.counts.set(slot, entry);
    return { ok: entry.count <= limit, limit, remaining: Math.max(0, limit - entry.count), resetAt };
  }
}

export class UpstashRateLimiter implements RateLimiter {
  constructor(
    private url: string,
    private token: string,
  ) {}

  async hit(key: string, limit: number, windowMs: number): Promise<LimitResult> {
    const { index, resetAt } = windowOf(windowMs, Date.now());
    const slot = `slod:api:${key}:${index}`;
    try {
      const res = await fetch(`${this.url.replace(/\/+$/, "")}/pipeline`, {
        method: "POST",
        headers: { Authorization: `Bearer ${this.token}`, "Content-Type": "application/json" },
        body: JSON.stringify([
          ["INCR", slot],
          ["PEXPIRE", slot, String(windowMs)],
        ]),
        signal: AbortSignal.timeout(1_000),
        cache: "no-store",
      });
      const body = (await res.json()) as { result?: unknown }[];
      const count = Number(body[0]?.result);
      if (!res.ok || !Number.isFinite(count)) throw new Error(`upstash ${res.status}`);
      return { ok: count <= limit, limit, remaining: Math.max(0, limit - count), resetAt };
    } catch (err) {
      // Fail open: an outage of the limiter must not take the API down with it.
      console.error("[api] rate limiter unavailable", err instanceof Error ? err.message : err);
      return { ok: true, limit, remaining: limit, resetAt };
    }
  }
}

let shared: RateLimiter | null = null;

export function rateLimiter(): RateLimiter {
  if (shared) return shared;
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (url && token) {
    shared = new UpstashRateLimiter(url, token);
  } else {
    if (process.env.NODE_ENV === "production") {
      console.warn(
        "[api] UPSTASH_REDIS_REST_URL/TOKEN not set: API rate limits are kept per server instance, not shared across instances.",
      );
    }
    shared = new MemoryRateLimiter();
  }
  return shared;
}

/** Salted hash of the client's address. Behind Vercel (and most proxies) the first X-Forwarded-For entry is the client. */
export function clientKey(headers: Headers): string {
  const ip = headers.get("x-forwarded-for")?.split(",")[0]?.trim() || headers.get("x-real-ip")?.trim() || "unknown";
  const salt = process.env.BETTER_AUTH_SECRET ?? "slod";
  return createHash("sha256").update(`${salt}:${ip}`).digest("hex").slice(0, 32);
}
