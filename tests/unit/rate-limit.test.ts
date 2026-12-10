import { afterEach, describe, expect, it, vi } from "vitest";
import { MemoryRateLimiter, UpstashRateLimiter, clientKey } from "@/server/api/rate-limit";

describe("MemoryRateLimiter", () => {
  it("counts per key within a fixed window and starts again in the next", async () => {
    let now = 60_000 * 10 + 5_000;
    const limiter = new MemoryRateLimiter(() => now);
    expect((await limiter.hit("a", 2, 60_000)).ok).toBe(true);
    const second = await limiter.hit("a", 2, 60_000);
    expect(second).toMatchObject({ ok: true, remaining: 0, resetAt: 60_000 * 11 });
    expect((await limiter.hit("a", 2, 60_000)).ok).toBe(false);
    expect((await limiter.hit("b", 2, 60_000)).ok).toBe(true);
    now += 60_000;
    expect(await limiter.hit("a", 2, 60_000)).toMatchObject({ ok: true, remaining: 1 });
  });
});

describe("UpstashRateLimiter", () => {
  afterEach(() => vi.unstubAllGlobals());

  const respond = (status: number, body: unknown) =>
    vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }));

  it("increments a windowed key with an expiry and allows requests under the limit", async () => {
    const fetchMock = respond(200, [{ result: 3 }, { result: 1 }]);
    vi.stubGlobal("fetch", fetchMock);
    const result = await new UpstashRateLimiter("https://redis.example/", "token").hit("hashed-key", 5, 60_000);
    expect(result).toMatchObject({ ok: true, limit: 5, remaining: 2 });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://redis.example/pipeline");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer token");
    const commands = JSON.parse(init.body as string) as string[][];
    expect(commands[0]![0]).toBe("INCR");
    expect(commands[0]![1]).toMatch(/^slod:api:hashed-key:\d+$/);
    expect(commands[1]).toEqual(["PEXPIRE", commands[0]![1], "60000"]);
  });

  it("refuses requests over the limit", async () => {
    vi.stubGlobal("fetch", respond(200, [{ result: 6 }, { result: 1 }]));
    expect(await new UpstashRateLimiter("https://redis.example", "t").hit("k", 5, 60_000)).toMatchObject({ ok: false, remaining: 0 });
  });

  it("fails open when Upstash rejects the credentials or is unreachable", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubGlobal("fetch", respond(401, { error: "WRONGPASS" }));
    expect((await new UpstashRateLimiter("https://redis.example", "bad").hit("k", 5, 60_000)).ok).toBe(true);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Promise.reject(new Error("timeout"))),
    );
    expect((await new UpstashRateLimiter("https://redis.example", "t").hit("k", 5, 60_000)).ok).toBe(true);
    expect(log).toHaveBeenCalledTimes(2);
    log.mockRestore();
  });
});

describe("clientKey", () => {
  it("hashes the first forwarded address, so no address is used as a key", () => {
    const a = clientKey(new Headers({ "x-forwarded-for": "203.0.113.9, 10.0.0.1" }));
    expect(a).toMatch(/^[0-9a-f]{32}$/);
    expect(a).not.toContain("203.0.113.9");
    expect(clientKey(new Headers({ "x-forwarded-for": "203.0.113.9" }))).toBe(a);
    expect(clientKey(new Headers({ "x-real-ip": "203.0.113.9" }))).toBe(a);
    expect(clientKey(new Headers({ "x-forwarded-for": "203.0.113.10" }))).not.toBe(a);
  });
});
