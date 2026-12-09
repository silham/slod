import { describe, expect, it } from "vitest";
import { bibtexCitation, escapeBibtex, plainTextCitation, type CitationInput } from "@/lib/citation";

const base: CitationInput = {
  slug: "sri-lanka-vegetable-prices",
  title: "Sri Lanka Vegetable Prices",
  version: "1.1.0",
  authors: ["Nadeesha Perera"],
  year: 2026,
  url: "https://slod.org/datasets/sri-lanka-vegetable-prices",
  publisherName: "Sri Lanka Open Data Directory (SLOD)",
  sourceNames: ["Hector Kobbekaduwa Agrarian Research and Training Institute"],
};

describe("plainTextCitation", () => {
  it("formats a single-author citation with sources", () => {
    expect(plainTextCitation(base, { datasetLabel: "Data set" })).toBe(
      "Nadeesha Perera (2026). Sri Lanka Vegetable Prices (Version 1.1.0) [Data set]. Sri Lanka Open Data Directory (SLOD). https://slod.org/datasets/sri-lanka-vegetable-prices Derived from: Hector Kobbekaduwa Agrarian Research and Training Institute.",
    );
  });

  it("joins multiple authors and omits empty sources", () => {
    const text = plainTextCitation({ ...base, authors: ["A", "B", "C"], sourceNames: [] }, { datasetLabel: "Data set" });
    expect(text.startsWith("A, B & C (2026).")).toBe(true);
    expect(text).not.toContain("Derived from");
  });
});

describe("bibtexCitation", () => {
  it("produces a @misc entry with a stable key", () => {
    const bib = bibtexCitation(base);
    expect(bib.startsWith("@misc{slod_sri_lanka_vegetable_prices_2026,")).toBe(true);
    expect(bib).toContain("  title = {Sri Lanka Vegetable Prices}");
    expect(bib).toContain("  version = {1.1.0}");
    expect(bib.trimEnd().endsWith("}")).toBe(true);
  });

  it("escapes special characters in user-supplied fields", () => {
    const bib = bibtexCitation({ ...base, title: "Prices & Margins_100% {raw}", authors: ["Data_Lab #1"] });
    expect(bib).toContain("title = {Prices \\& Margins\\_100\\% \\{raw\\}}");
    expect(bib).toContain("author = {Data\\_Lab \\#1}");
  });
});

describe("escapeBibtex", () => {
  it("escapes backslash, tilde and caret as text commands", () => {
    expect(escapeBibtex("a\\b~c^d")).toBe("a\\textbackslash{}b\\textasciitilde{}c\\textasciicircum{}d");
  });
});
