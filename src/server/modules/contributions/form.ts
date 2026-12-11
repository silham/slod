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

/** Every stored source key: the form shows name and link, and carries older drafts' other keys in hidden fields. */
const SOURCE_KEYS = ["sourceId", "name", "url", "publicationTitle", "publicationUrl", "pageReference", "tableReference"] as const;
const LINK_KEYS = ["url", "label"] as const;
export const MAX_ROWS = 10;

/** Indexed rows ("sources.0.name", "sources.1.name", …), in order, skipping empty ones. */
function rows<K extends string>(form: FormData, prefix: string, keys: readonly K[]): Partial<Record<K, string>>[] {
  const out: Partial<Record<K, string>>[] = [];
  for (let i = 0; i < MAX_ROWS; i++) {
    const row: Partial<Record<K, string>> = {};
    for (const key of keys) {
      const v = str(form, `${prefix}.${i}.${key}`);
      if (v !== undefined) row[key] = v;
    }
    if (Object.keys(row).length) out.push(row);
  }
  return out;
}

/** Licence fields that do not apply to the chosen licence, and are hidden in the form. */
export function hiddenByLicence(licenseId: unknown): string[] {
  if (licenseId === "custom") return ["redistributionNotes"];
  if (licenseId === "unknown") return ["licenseName", "licenseUrl"];
  if (typeof licenseId === "string" && licenseId) return ["licenseName", "licenseUrl", "redistributionNotes"];
  return [];
}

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
  // Fields the chosen licence hides are still in the form; never keep their stale values.
  for (const key of hiddenByLicence(out.licenseId)) delete out[key];
  const notApplicable = form.get("originalSourceNotApplicable") === "on";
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
  out.sources = notApplicable ? [] : rows(form, "sources", SOURCE_KEYS);
  out.links = rows(form, "links", LINK_KEYS);
  out.originalSourceNotApplicable = notApplicable;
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
