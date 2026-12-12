import { describe, expect, it } from "vitest";
import { generateToken, hashToken, isSuspended, looksLikeToken, parseAuthorization, TOKEN_PREFIX } from "@/server/modules/api-tokens/token";

describe("token generation", () => {
  it("makes prefixed, fixed-length, unique tokens", () => {
    const a = generateToken();
    const b = generateToken();
    expect(a.token.startsWith(TOKEN_PREFIX)).toBe(true);
    expect(a.token).toHaveLength(TOKEN_PREFIX.length + 43);
    expect(looksLikeToken(a.token)).toBe(true);
    expect(a.token).not.toBe(b.token);
  });

  it("hashes deterministically and never stores the token itself", () => {
    const { token, hash, displayPrefix } = generateToken();
    expect(hash).toBe(hashToken(token));
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hash).not.toContain(token);
    expect(token.startsWith(displayPrefix)).toBe(true);
    expect(displayPrefix.length).toBeLessThan(token.length);
  });
});

describe("parseAuthorization", () => {
  const { token } = generateToken();

  it("accepts a bearer token, whatever the case of the scheme", () => {
    expect(parseAuthorization(`Bearer ${token}`)).toEqual({ kind: "token", token });
    expect(parseAuthorization(`bearer ${token}`)).toEqual({ kind: "token", token });
  });

  it("treats an absent or blank header as missing", () => {
    expect(parseAuthorization(null)).toEqual({ kind: "missing" });
    expect(parseAuthorization(undefined)).toEqual({ kind: "missing" });
    expect(parseAuthorization("   ")).toEqual({ kind: "missing" });
  });

  it.each([
    ["another scheme", `Basic ${token}`],
    ["no scheme", token],
    ["two spaces", `Bearer  ${token}`],
    ["trailing text", `Bearer ${token} extra`],
    ["wrong prefix", `Bearer other_${token.slice(TOKEN_PREFIX.length)}`],
    ["too short", `Bearer ${token.slice(0, -1)}`],
    ["too long", `Bearer ${token}x`],
    ["bad characters", `Bearer ${token.slice(0, -1)}!`],
  ])("calls %s malformed", (_name, header) => {
    expect(parseAuthorization(header)).toEqual({ kind: "malformed" });
  });
});

describe("isSuspended", () => {
  const now = new Date("2026-12-12T00:00:00Z");
  const future = new Date("2026-12-13T00:00:00Z");
  const past = new Date("2026-12-11T00:00:00Z");

  it("is false for users who are not banned", () => {
    expect(isSuspended({ banned: false }, now)).toBe(false);
    expect(isSuspended({ banned: null, banExpires: future }, now)).toBe(false);
  });

  it("is true for a ban with no expiry or an expiry in the future", () => {
    expect(isSuspended({ banned: true, banExpires: null }, now)).toBe(true);
    expect(isSuspended({ banned: true, banExpires: future }, now)).toBe(true);
  });

  it("is false once the ban has expired", () => {
    expect(isSuspended({ banned: true, banExpires: past }, now)).toBe(false);
  });
});
