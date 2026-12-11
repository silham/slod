import { describe, expect, it } from "vitest";
import {
  datasetEditorValues,
  errorField,
  errorsByField,
  suggestionEditorValues,
  summarizeRetrieved,
} from "@/server/modules/contributions/editor-values";
import { allowedExtension, quarantineKey } from "@/server/lib/storage";

const retrievedRaw = {
  provider: "zenodo",
  external_id: "10337741",
  canonical_url: "https://zenodo.org/records/10337741",
  title: "Sri Lanka rainfall",
  description: "Monthly rainfall.",
  license_hint: "cc-by-4.0",
  publication_date: "2023-12-11T00:00:00Z",
  keywords: ["rainfall", 42, "climate"],
  files: [{ name: "a.csv" }, { name: "b.csv" }],
  warnings: ["no_license_detected"],
};

describe("summarizeRetrieved", () => {
  it("reads the worker's snake_case result defensively", () => {
    const r = summarizeRetrieved(retrievedRaw);
    expect(r).toMatchObject({
      provider: "zenodo",
      title: "Sri Lanka rainfall",
      licenseHint: "cc-by-4.0",
      licenseSuggestion: { id: "CC-BY-4.0" },
      publicationDate: "2023-12-11",
      keywords: ["rainfall", "climate"],
      fileCount: 2,
      warnings: ["no_license_detected"],
    });
  });

  it("returns null for anything that is not an object", () => {
    expect(summarizeRetrieved(null)).toBeNull();
    expect(summarizeRetrieved([1, 2])).toBeNull();
    expect(summarizeRetrieved("x")).toBeNull();
  });

  it("does not suggest a licence it does not know", () => {
    expect(summarizeRetrieved({ ...retrievedRaw, license_hint: "other" })?.licenseSuggestion).toBeNull();
  });
});

describe("datasetEditorValues", () => {
  const retrieved = summarizeRetrieved(retrievedRaw);

  it("fills only empty fields from retrieved metadata, and never the licence", () => {
    const v = datasetEditorValues({}, retrieved);
    expect(v.title).toBe("Sri Lanka rainfall");
    expect(v.description).toBe("Monthly rainfall.");
    expect(v.keywords).toBe("rainfall, climate");
    expect(v.issuedDate).toBe("2023-12-11");
    expect(v.licenseId).toBe("");
  });

  it("keeps what the contributor entered", () => {
    const v = datasetEditorValues({ title: "Mine", keywords: ["a"], licenseId: "CC0-1.0" }, retrieved);
    expect(v.title).toBe("Mine");
    expect(v.keywords).toBe("a");
    expect(v.licenseId).toBe("CC0-1.0");
  });

  it("flattens the first source and the dictionary for the form", () => {
    const v = datasetEditorValues(
      {
        sources: [{ name: "Department of Census and Statistics", pageReference: "p. 4" }],
        originalSourceNotApplicable: false,
        dataDictionary: [{ name: "year", type: "integer", description: "Calendar year", units: null }],
      },
      null,
    );
    expect(v["source.name"]).toBe("Department of Census and Statistics");
    expect(v["source.pageReference"]).toBe("p. 4");
    expect(v["source.url"]).toBe("");
    expect(v.dataDictionary).toBe("year | integer | Calendar year");
    expect(v.originalSourceNotApplicable).toBe(false);
  });
});

describe("suggestionEditorValues", () => {
  it("stringifies the year", () => {
    expect(suggestionEditorValues({ kind: "PUBLICATION", publicationYear: 2021 })).toMatchObject({
      kind: "PUBLICATION",
      publicationYear: "2021",
    });
  });
});

describe("error mapping", () => {
  it("maps schema paths to the form field that shows them", () => {
    expect(errorField("sources.0.url")).toBe("source.url");
    expect(errorField("sources")).toBe("originalSourceNotApplicable");
    expect(errorField("sources.0")).toBe("originalSourceNotApplicable");
    expect(errorField("keywords.3")).toBe("keywords");
    expect(errorField("dataDictionary.2.name")).toBe("dataDictionary");
    expect(errorField("title")).toBe("title");
  });

  it("keeps the first error per field", () => {
    expect(errorsByField({ "keywords.0": "tooLong", "keywords.1": "tooShort", title: "required" })).toEqual({
      keywords: "tooLong",
      title: "required",
    });
  });
});

describe("storage naming", () => {
  it("allows only supported data extensions, by the final suffix", () => {
    expect(allowedExtension("Data.CSV")).toBe("csv");
    expect(allowedExtension("table.parquet")).toBe("parquet");
    expect(allowedExtension("data.csv.exe")).toBeNull();
    expect(allowedExtension("archive.tar.gz")).toBeNull();
    expect(allowedExtension("noext")).toBeNull();
  });

  it("builds keys only from server-side ids", () => {
    expect(quarantineKey("s1", "f1", "zip")).toBe("quarantine/s1/f1.zip");
  });
});
