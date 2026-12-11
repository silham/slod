import { afterEach, describe, expect, it, vi } from "vitest";
import { verifyTurnstile } from "@/server/lib/turnstile";

const respond = (body: unknown) => vi.fn(async () => new Response(JSON.stringify(body)));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("verifyTurnstile", () => {
  it("is off without a secret key", async () => {
    vi.stubEnv("TURNSTILE_SECRET_KEY", "");
    const fetch = respond({ success: false });
    vi.stubGlobal("fetch", fetch);
    expect(await verifyTurnstile("")).toBe(true);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("rejects a missing or oversized token without asking Cloudflare", async () => {
    vi.stubEnv("TURNSTILE_SECRET_KEY", "secret");
    const fetch = respond({ success: true });
    vi.stubGlobal("fetch", fetch);
    expect(await verifyTurnstile("")).toBe(false);
    expect(await verifyTurnstile("x".repeat(2049))).toBe(false);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("sends the secret and token, and follows the answer", async () => {
    vi.stubEnv("TURNSTILE_SECRET_KEY", "secret");
    const fetch = vi.fn(async (_url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body)) as { secret: string; response: string };
      return new Response(JSON.stringify({ success: body.secret === "secret" && body.response === "good" }));
    });
    vi.stubGlobal("fetch", fetch);
    expect(await verifyTurnstile("good")).toBe(true);
    expect(await verifyTurnstile("bad")).toBe(false);
  });

  it("fails closed when Cloudflare cannot be reached", async () => {
    vi.stubEnv("TURNSTILE_SECRET_KEY", "secret");
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new DOMException("timed out", "TimeoutError");
      }),
    );
    expect(await verifyTurnstile("good")).toBe(false);
  });
});
