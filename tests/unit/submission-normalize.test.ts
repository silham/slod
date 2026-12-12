import { describe, expect, it } from "vitest";
import { hiddenByLicence, normalizeDatasetDraft } from "@/server/modules/contributions/normalize";

describe("normalizeDatasetDraft", () => {
  it("trims strings and drops empty ones and nulls", () => {
    expect(normalizeDatasetDraft({ title: "  Rainfall ", summary: "   ", description: null, language: "en" })).toEqual({
      title: "Rainfall",
      language: "en",
    });
  });

  it("keeps empty arrays and false booleans: they are values, not blanks", () => {
    expect(normalizeDatasetDraft({ sources: [], links: [], originalSourceNotApplicable: false })).toEqual({
      sources: [],
      links: [],
      originalSourceNotApplicable: false,
    });
  });

  it("trims, de-duplicates and drops blank keywords", () => {
    expect(normalizeDatasetDraft({ keywords: [" rain ", "rain", "", "  ", "climate"] }).keywords).toEqual(["rain", "climate"]);
  });

  it("drops empty keys inside source and link rows, and rows that end up empty", () => {
    const out = normalizeDatasetDraft({
      sources: [{ name: " DCS ", url: "" }, { name: "", url: null }, {}],
      links: [{ url: "https://example.org/a", label: "  " }, {}],
    });
    expect(out.sources).toEqual([{ name: "DCS" }]);
    expect(out.links).toEqual([{ url: "https://example.org/a" }]);
  });

  it("clears sources when the original source does not apply", () => {
    expect(normalizeDatasetDraft({ sources: [{ name: "DCS" }], originalSourceNotApplicable: true }).sources).toEqual([]);
  });

  it("removes licence fields the chosen licence hides", () => {
    const base = { licenseName: "Own", licenseUrl: "https://example.org/l", redistributionNotes: "notes" };
    expect(normalizeDatasetDraft({ ...base, licenseId: "CC-BY-4.0" })).toEqual({ licenseId: "CC-BY-4.0" });
    expect(normalizeDatasetDraft({ ...base, licenseId: "custom" })).not.toHaveProperty("redistributionNotes");
    expect(normalizeDatasetDraft({ ...base, licenseId: "unknown" })).toEqual({ licenseId: "unknown", redistributionNotes: "notes" });
  });

  it("leaves a draft without a licence alone", () => {
    expect(normalizeDatasetDraft({ licenseName: "Own" })).toEqual({ licenseName: "Own" });
  });

  it("does not change its input", () => {
    const input = { title: " a ", keywords: ["x", "x"] };
    normalizeDatasetDraft(input);
    expect(input).toEqual({ title: " a ", keywords: ["x", "x"] });
  });
});

describe("hiddenByLicence", () => {
  it("is empty without a licence", () => {
    expect(hiddenByLicence(undefined)).toEqual([]);
    expect(hiddenByLicence("")).toEqual([]);
  });
});
