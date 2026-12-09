import { describe, expect, it } from "vitest";
import { safeReturnTo } from "@/lib/safe-redirect";

describe("safeReturnTo", () => {
  it.each(["/dashboard", "/en/dashboard?tab=1", "/datasets/x#citation"])("keeps same-origin path %s", (path) => {
    expect(safeReturnTo(path)).toBe(path);
  });

  it.each([
    null,
    "",
    "https://evil.example/",
    "//evil.example/",
    "/\\evil.example",
    "\\\\evil.example",
    "javascript:alert(1)",
    "dashboard",
    "/%0d%0aSet-Cookie:x",
  ])("falls back for %s", (value) => {
    const result = safeReturnTo(value);
    expect(result.startsWith("/")).toBe(true);
    expect(result.startsWith("//")).toBe(false);
    expect(result === "/dashboard" || !/^https?:/.test(result)).toBe(true);
  });

  it("uses the provided fallback", () => {
    expect(safeReturnTo("//x", "/")).toBe("/");
  });
});
