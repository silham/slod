import { describe, expect, it } from "vitest";
import { formatBytes, formatTemporal } from "@/lib/format";

describe("formatBytes", () => {
  it("uses decimal units", () => {
    expect(formatBytes(512, "en")).toBe("512 byte");
    expect(formatBytes(1_500_000, "en")).toBe("1.5 MB");
    expect(formatBytes(-1, "en")).toBe("");
  });
});

describe("formatTemporal", () => {
  it("formats ranges in UTC", () => {
    expect(formatTemporal(new Date("2018-01-01T00:00:00Z"), new Date("2024-06-30T00:00:00Z"), "en")).toBe("January 2018 – June 2024");
    expect(formatTemporal(null, null, "en")).toBeNull();
    expect(formatTemporal(new Date("2020-03-01T00:00:00Z"), new Date("2020-03-31T00:00:00Z"), "en")).toBe("March 2020");
  });
});
