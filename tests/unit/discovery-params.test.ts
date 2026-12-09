import { describe, expect, it } from "vitest";
import { escapeLike, hasActiveFilters, parseDiscoveryParams, prefixTsQuery, toSearchParams } from "@/server/modules/discovery/params";

describe("parseDiscoveryParams", () => {
  it("defaults to recent sort and page 1 without a query", () => {
    expect(parseDiscoveryParams({})).toMatchObject({ sort: "recent", page: 1 });
  });

  it("defaults to relevance with a query", () => {
    expect(parseDiscoveryParams({ q: "rice" })).toMatchObject({ q: "rice", sort: "relevance" });
  });

  it("falls back from relevance when there is no query", () => {
    expect(parseDiscoveryParams({ sort: "relevance" }).sort).toBe("recent");
  });

  it("drops invalid values instead of failing", () => {
    const query = parseDiscoveryParams({
      category: "../etc",
      verification: "OFFICIAL",
      host: "FTP",
      page: "-3",
      year: "abc",
      publishedFrom: "2024-13-45",
      sort: "popular",
    });
    expect(query.category).toBeUndefined();
    expect(query.verification).toBeUndefined();
    expect(query.host).toBeUndefined();
    expect(query.page).toBe(1);
    expect(query.year).toBeUndefined();
    expect(query.publishedFrom).toBeUndefined();
    expect(query.sort).toBe("recent");
  });

  it("takes the first value of repeated params and normalises case", () => {
    const query = parseDiscoveryParams({ category: ["Agriculture", "health"], format: "csv" });
    expect(query.category).toBe("agriculture");
    expect(query.format).toBe("CSV");
  });

  it("treats a blank query as absent", () => {
    expect(parseDiscoveryParams({ q: "   " }).q).toBeUndefined();
  });

  it("caps the page number", () => {
    expect(parseDiscoveryParams({ page: "100000" }).page).toBe(1);
  });
});

describe("toSearchParams", () => {
  it("omits defaults and round-trips filters", () => {
    const query = parseDiscoveryParams({ q: "rice", category: "agriculture", page: "1" });
    const params = toSearchParams(query);
    expect(params.get("q")).toBe("rice");
    expect(params.get("category")).toBe("agriculture");
    expect(params.has("page")).toBe(false);
    expect(params.has("sort")).toBe(false);
    expect(parseDiscoveryParams(Object.fromEntries(params))).toEqual(query);
  });

  it("applies overrides", () => {
    const params = toSearchParams(parseDiscoveryParams({ q: "rice" }), { page: 3 });
    expect(params.get("page")).toBe("3");
  });
});

describe("hasActiveFilters", () => {
  it("ignores sort and page", () => {
    expect(hasActiveFilters(parseDiscoveryParams({ sort: "title", page: "2" }))).toBe(false);
    expect(hasActiveFilters(parseDiscoveryParams({ format: "csv" }))).toBe(true);
  });
});

describe("prefixTsQuery", () => {
  it("adds a prefix match to the last token", () => {
    expect(prefixTsQuery("rice pad")).toBe("rice & pad:*");
  });

  it("strips tsquery operators and punctuation", () => {
    expect(prefixTsQuery("a & b | !c:* 'd'")).toBe("a & b & c & d:*");
    expect(prefixTsQuery("&|!()")).toBeNull();
  });

  it("keeps non-Latin letters (Sinhala, Tamil)", () => {
    expect(prefixTsQuery("සහල් அரிசி")).toBe("සහල් & அரிசி:*");
  });

  it("limits the number of tokens", () => {
    expect(prefixTsQuery("a b c d e f g h i j")?.split(" & ")).toHaveLength(8);
  });
});

describe("escapeLike", () => {
  it("escapes LIKE metacharacters", () => {
    expect(escapeLike("100%_\\")).toBe("100\\%\\_\\\\");
  });
});
