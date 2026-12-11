import { describe, expect, it, vi } from "vitest";

// The auth config reads the key when it loads, so set it before importing.
vi.stubEnv("TURNSTILE_SECRET_KEY", "test-secret");
const { auth } = await import("@/server/auth/config");

const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  auth.handler(
    new Request(`http://localhost:3000/api/auth${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: "http://localhost:3000", ...headers },
      body: JSON.stringify(body),
    }),
  );

describe("the bot check on the auth routes", () => {
  const account = { name: "Captcha Test", email: "captcha-test@example.test", password: "a-long-password-1" };

  it("refuses to sign anyone up without a token", async () => {
    const response = await post("/sign-up/email", account);
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: "MISSING_RESPONSE" });
  });

  it("refuses a token that Cloudflare rejects", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ success: false }), { headers: { "Content-Type": "application/json" } })),
    );
    const response = await post("/sign-up/email", account, { "x-captcha-response": "forged" });
    vi.unstubAllGlobals();
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: "VERIFICATION_FAILED" });
  });

  it("leaves password sign-in alone", async () => {
    const response = await post("/sign-in/email", { email: "nobody@example.test", password: "a-long-password-1" });
    expect(response.status).toBe(401);
  });
});
