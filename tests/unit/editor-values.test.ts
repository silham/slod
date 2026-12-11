import { describe, expect, it } from "vitest";
import {
  datasetEditorValues,
  errorField,
  errorsByField,
  linkRows,
  sourceRows,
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

  it("flattens the dictionary for the form", () => {
    const v = datasetEditorValues(
      {
        originalSourceNotApplicable: false,
        dataDictionary: [{ name: "year", type: "integer", description: "Calendar year", units: null }],
      },
      null,
    );
    expect(v.dataDictionary).toBe("year | integer | Calendar year");
    expect(v.originalSourceNotApplicable).toBe(false);
  });
});

describe("source and link rows", () => {
  it("shows each source as a name and a link, keeping an older draft's other details", () => {
    const rows = sourceRows({
      sources: [
        { name: "Department of Census and Statistics", publicationUrl: "https://www.statistics.gov.lk/a", pageReference: "p. 4" },
        { sourceId: "8c7b2a43-6f5e-4d3c-9b1a-0f2e3d4c5b6a" },
      ],
    });
    expect(rows).toEqual([
      {
        sourceId: "",
        name: "Department of Census and Statistics",
        link: "https://www.statistics.gov.lk/a",
        extra: { pageReference: "p. 4" },
      },
      { sourceId: "8c7b2a43-6f5e-4d3c-9b1a-0f2e3d4c5b6a", name: "", link: "", extra: {} },
    ]);
  });

  it("lists other platforms with an empty label when none was given", () => {
    expect(linkRows({ links: [{ url: "https://www.kaggle.com/datasets/x/y" }] })).toEqual([
      { url: "https://www.kaggle.com/datasets/x/y", label: "" },
    ]);
    expect(linkRows({})).toEqual([]);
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
    expect(errorField("sources.2.publicationUrl")).toBe("sources.2.publicationUrl");
    expect(errorField("sources.1.name")).toBe("sources.1.name");
    expect(errorField("sources.1.sourceId")).toBe("sources.1.name");
    // An older draft's hidden details show on the row's link.
    expect(errorField("sources.0.url")).toBe("sources.0.publicationUrl");
    expect(errorField("sources")).toBe("originalSourceNotApplicable");
    expect(errorField("links.3.url")).toBe("links.3.url");
    expect(errorField("links.3.label")).toBe("links.3.label");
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
