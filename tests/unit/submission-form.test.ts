import { describe, expect, it } from "vitest";
import { missingItems, stepOf, stepsWithErrors } from "@/components/submit/steps";
import { sameLink, guessProviderOf } from "@/lib/hosting";
import { datasetDraftFromForm, hiddenByLicence } from "@/server/modules/contributions/form";
import { datasetDraftSchema, datasetSubmitSchema } from "@/server/modules/contributions/schemas";

function form(entries: Record<string, string>): FormData {
  const f = new FormData();
  for (const [k, v] of Object.entries(entries)) f.set(k, v);
  return f;
}

describe("datasetDraftFromForm", () => {
  it("reads several source rows in order and skips empty ones", () => {
    const out = datasetDraftFromForm(
      form({
        "sources.0.name": "Department of Census and Statistics",
        "sources.0.publicationUrl": "https://www.statistics.gov.lk/a",
        "sources.1.name": "  ",
        "sources.1.publicationUrl": "",
        "sources.2.name": "Central Bank of Sri Lanka",
        "sources.2.sourceId": "",
      }),
    );
    expect(out.sources).toEqual([
      { name: "Department of Census and Statistics", publicationUrl: "https://www.statistics.gov.lk/a" },
      { name: "Central Bank of Sri Lanka" },
    ]);
  });

  it("keeps an older draft's hidden source details", () => {
    const out = datasetDraftFromForm(form({ "sources.0.name": "DCS", "sources.0.pageReference": "p. 4" }));
    expect(out.sources).toEqual([{ name: "DCS", pageReference: "p. 4" }]);
  });

  it("drops the sources when there is no separate original source", () => {
    const out = datasetDraftFromForm(form({ "sources.0.name": "DCS", originalSourceNotApplicable: "on" }));
    expect(out.sources).toEqual([]);
    expect(out.originalSourceNotApplicable).toBe(true);
  });

  it("reads platform links", () => {
    const out = datasetDraftFromForm(
      form({ "links.0.url": "https://www.kaggle.com/datasets/a/b", "links.0.label": "Kaggle", "links.1.url": "" }),
    );
    expect(out.links).toEqual([{ url: "https://www.kaggle.com/datasets/a/b", label: "Kaggle" }]);
  });

  it.each([
    ["CC-BY-4.0", { attributionText: "Credit DCS" }],
    ["custom", { licenseName: "Terms of use", licenseUrl: "https://example.org/terms", attributionText: "Credit DCS" }],
    ["unknown", { redistributionNotes: "Shared on request.", attributionText: "Credit DCS" }],
  ])("keeps only the licence details that apply to %s", (licenseId, kept) => {
    const out = datasetDraftFromForm(
      form({
        licenseId,
        licenseName: "Terms of use",
        licenseUrl: "https://example.org/terms",
        redistributionNotes: "Shared on request.",
        attributionText: "Credit DCS",
      }),
    );
    const { licenseId: id, ...licence } = Object.fromEntries(
      Object.entries(out).filter(([k]) => ["licenseId", "licenseName", "licenseUrl", "redistributionNotes", "attributionText"].includes(k)),
    );
    expect(id).toBe(licenseId);
    expect(licence).toEqual(kept);
  });

  it("drops nothing before a licence is chosen", () => {
    expect(hiddenByLicence(undefined)).toEqual([]);
  });
});

describe("platform links in the proposal", () => {
  const base = {
    title: "District rainfall",
    summary: "Monthly rainfall by district.",
    description: "Monthly rainfall totals for every district of Sri Lanka, from 2010 to 2023.",
    categoryId: "8c7b2a43-6f5e-4d3c-9b1a-0f2e3d4c5b6a",
    licenseId: "CC-BY-4.0",
    originalSourceNotApplicable: true,
  };

  it("rejects the same link twice", () => {
    const r = datasetSubmitSchema.safeParse({
      ...base,
      links: [{ url: "https://www.kaggle.com/datasets/a/b" }, { url: "https://kaggle.com/datasets/a/b/" }],
    });
    expect(r.success).toBe(false);
    expect(r.error?.issues.map((i) => [i.path.join("."), i.message])).toContainEqual(["links.1.url", "duplicateLink"]);
  });

  it("rejects a link to an internal address, even in a draft", () => {
    expect(datasetDraftSchema.safeParse({ links: [{ url: "http://localhost/x" }] }).success).toBe(false);
  });

  it("defaults to no links", () => {
    const r = datasetSubmitSchema.safeParse(base);
    expect(r.success && r.data.links).toEqual([]);
  });
});

describe("hosting helpers", () => {
  it("recognises known platforms and treats the rest as plain web links", () => {
    expect(guessProviderOf("https://huggingface.co/datasets/a/b")).toBe("HUGGING_FACE");
    expect(guessProviderOf("https://zenodo.org/records/1")).toBe("ZENODO");
    expect(guessProviderOf("https://www.kaggle.com/datasets/a/b")).toBe("HTTP");
    expect(guessProviderOf("not a url")).toBeNull();
    expect(guessProviderOf("ftp://example.org/a")).toBeNull();
  });

  it("treats small differences in a link as the same link", () => {
    expect(sameLink("https://www.Example.org/a/", "https://example.org/a#top")).toBe(true);
    expect(sameLink("https://example.org/a", "https://example.org/b")).toBe(false);
    expect(sameLink("https://example.org/a?x=1", "https://example.org/a?x=2")).toBe(false);
  });
});

describe("submission steps", () => {
  it("places each field on its step", () => {
    expect(stepOf("links.2.url")).toBe("data");
    expect(stepOf("repositoryUrl")).toBe("data");
    expect(stepOf("summary")).toBe("description");
    expect(stepOf("licenseName")).toBe("licence");
    expect(stepOf("sources.1.publicationUrl")).toBe("sources");
    expect(stepOf("originalSourceNotApplicable")).toBe("sources");
    expect(stepOf("dataDictionary")).toBe("coverage");
    expect(stepOf("_form")).toBeNull();
  });

  it("lists the steps with errors in step order", () => {
    expect(stepsWithErrors({ temporalEnd: "endBeforeStart", title: "required", _form: "generic" })).toEqual(["description", "coverage"]);
  });

  it("lists what is still required, following the chosen licence", () => {
    const opts = { dataComplete: false, dataLabel: "Repository URL" };
    expect(missingItems({}, opts).map((m) => m.field)).toEqual([
      "data",
      "title",
      "summary",
      "description",
      "categoryId",
      "licenseId",
      "sources.0.name",
    ]);
    const filled = {
      title: "t",
      summary: "s",
      description: "d",
      categoryId: "c",
      "sources.3.publicationUrl": "https://example.org",
    };
    expect(missingItems({ ...filled, licenseId: "custom" }, { ...opts, dataComplete: true }).map((m) => m.field)).toEqual(["licenseName"]);
    expect(missingItems({ ...filled, licenseId: "unknown" }, { ...opts, dataComplete: true }).map((m) => m.field)).toEqual([
      "redistributionNotes",
    ]);
    expect(missingItems({ ...filled, licenseId: "CC0-1.0" }, { ...opts, dataComplete: true })).toEqual([]);
    expect(
      missingItems(
        { ...filled, "sources.3.publicationUrl": "", originalSourceNotApplicable: "on", licenseId: "MIT" },
        { ...opts, dataComplete: true },
      ),
    ).toEqual([]);
  });
});
