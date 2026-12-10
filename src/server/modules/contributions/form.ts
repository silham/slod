import type { DatasetDraft, SuggestionDraft } from "./schemas";

/**
 * FormData -> proposal input. Only known keys are read; empty strings mean
 * "not provided". The result is still untrusted: callers validate it with the
 * draft or submit schema.
 */

function str(form: FormData, key: string): string | undefined {
  const v = form.get(key);
  if (typeof v !== "string") return undefined;
  const t = v.trim();
  return t === "" ? undefined : t;
}

const DATASET_TEXT_KEYS = [
  "title",
  "summary",
  "description",
  "useCases",
  "language",
  "categoryId",
  "subcategoryId",
  "licenseId",
  "licenseName",
  "licenseUrl",
  "attributionText",
  "redistributionNotes",
  "issuedDate",
  "temporalStart",
  "temporalEnd",
  "temporalCoverageNote",
  "geographicCoverage",
  "spatialGranularity",
  "extractionMethod",
  "transformationProcess",
  "cleaningProcedures",
  "assumptions",
  "limitations",
  "knownIssues",
] as const;

const SOURCE_KEYS = ["sourceId", "name", "url", "publicationTitle", "publicationUrl", "pageReference", "tableReference"] as const;

/** "name | type | description | units" per line. */
export function parseDictionaryText(value: string | undefined): DatasetDraft["dataDictionary"] {
  if (!value) return undefined;
  const rows = value
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [name = "", type = "", description = "", units = ""] = line.split("|").map((p) => p.trim());
      return { name, type: type || "string", description: description || null, units: units || null };
    });
  return rows.length ? rows : undefined;
}

export function dictionaryToText(rows: DatasetDraft["dataDictionary"]): string {
  return (rows ?? []).map((r) => [r.name, r.type, r.description ?? "", r.units ?? ""].join(" | ").replace(/( \| )+$/, "")).join("\n");
}

export function datasetDraftFromForm(form: FormData): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of DATASET_TEXT_KEYS) {
    const v = str(form, key);
    if (v !== undefined) out[key] = v;
  }
  const keywords = str(form, "keywords");
  if (keywords !== undefined) {
    out.keywords = [
      ...new Set(
        keywords
          .split(",")
          .map((k) => k.trim())
          .filter(Boolean),
      ),
    ];
  }
  const source: Record<string, string> = {};
  for (const key of SOURCE_KEYS) {
    const v = str(form, `source.${key}`);
    if (v !== undefined) source[key] = v;
  }
  out.sources = Object.keys(source).length ? [source] : [];
  out.originalSourceNotApplicable = form.get("originalSourceNotApplicable") === "on";
  const dictionary = parseDictionaryText(str(form, "dataDictionary"));
  if (dictionary) out.dataDictionary = dictionary;
  return out;
}

const SUGGESTION_TEXT_KEYS = [
  "kind",
  "existingSourceId",
  "institutionName",
  "institutionAcronym",
  "institutionWebsite",
  "institutionType",
  "publicationTitle",
  "publicationUrl",
  "publicationType",
  "notes",
] as const;

export function suggestionDraftFromForm(form: FormData): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of SUGGESTION_TEXT_KEYS) {
    const v = str(form, key);
    if (v !== undefined) out[key] = v;
  }
  const year = str(form, "publicationYear");
  if (year !== undefined) out.publicationYear = /^\d+$/.test(year) ? Number(year) : year;
  return out;
}

export type { DatasetDraft, SuggestionDraft };
