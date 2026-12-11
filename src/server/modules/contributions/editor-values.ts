import { dictionaryToText } from "./form";
import { matchLicenseHint } from "./licenses";
import type { DatasetDraft, SuggestionDraft } from "./schemas";

/**
 * Flat form values (field name -> value) for the submission editor, built from
 * the stored proposal. Pure: no I/O, safe to unit test.
 */
export type EditorValues = Record<string, string | boolean>;

/** The subset of a worker inspection result the editor uses. Keys are as the worker writes them. */
export type RetrievedSummary = {
  provider: string | null;
  title: string | null;
  description: string | null;
  licenseHint: string | null;
  /** A known licence matching the hint, offered as a suggestion only. */
  licenseSuggestion: { id: string; name: string } | null;
  publicationDate: string | null;
  keywords: string[];
  fileCount: number;
  warnings: string[];
};

const asString = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);

export function summarizeRetrieved(raw: unknown): RetrievedSummary | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const list = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
  const licenseHint = asString(r.license_hint);
  const match = matchLicenseHint(licenseHint);
  const date = asString(r.publication_date);
  return {
    provider: asString(r.provider),
    title: asString(r.title),
    description: asString(r.description),
    licenseHint,
    licenseSuggestion: match ? { id: match.id, name: match.name } : null,
    publicationDate: date && /^\d{4}-\d{2}-\d{2}/.test(date) ? date.slice(0, 10) : null,
    keywords: list(r.keywords).slice(0, 20),
    fileCount: Array.isArray(r.files) ? r.files.length : 0,
    warnings: list(r.warnings),
  };
}

/**
 * Dataset editor values. Retrieved metadata fills only fields the contributor
 * has left empty, and never the licence: a provider's licence is shown as a
 * hint for the contributor to confirm.
 */
export function datasetEditorValues(proposal: DatasetDraft, retrieved: RetrievedSummary | null): EditorValues {
  const p = proposal;
  const values: EditorValues = {
    title: p.title ?? retrieved?.title?.slice(0, 200) ?? "",
    summary: p.summary ?? "",
    description: p.description ?? retrieved?.description?.slice(0, 20_000) ?? "",
    useCases: p.useCases ?? "",
    language: p.language ?? "",
    categoryId: p.categoryId ?? "",
    subcategoryId: p.subcategoryId ?? "",
    keywords: (p.keywords?.length ? p.keywords : (retrieved?.keywords ?? [])).join(", "),
    licenseId: p.licenseId ?? "",
    licenseName: p.licenseName ?? "",
    licenseUrl: p.licenseUrl ?? "",
    attributionText: p.attributionText ?? "",
    redistributionNotes: p.redistributionNotes ?? "",
    originalSourceNotApplicable: p.originalSourceNotApplicable ?? false,
    issuedDate: p.issuedDate ?? retrieved?.publicationDate ?? "",
    temporalStart: p.temporalStart ?? "",
    temporalEnd: p.temporalEnd ?? "",
    temporalCoverageNote: p.temporalCoverageNote ?? "",
    geographicCoverage: p.geographicCoverage ?? "",
    spatialGranularity: p.spatialGranularity ?? "",
    extractionMethod: p.extractionMethod ?? "",
    transformationProcess: p.transformationProcess ?? "",
    cleaningProcedures: p.cleaningProcedures ?? "",
    assumptions: p.assumptions ?? "",
    limitations: p.limitations ?? "",
    knownIssues: p.knownIssues ?? "",
    dataDictionary: dictionaryToText(p.dataDictionary),
  };
  return values;
}

/** One source row in the editor. `extra` carries an older draft's other keys, kept in hidden fields. */
export type SourceRow = { sourceId: string; name: string; link: string; extra: Record<string, string> };
export type LinkRow = { url: string; label: string };

export function sourceRows(proposal: DatasetDraft): SourceRow[] {
  return (proposal.sources ?? []).map(({ sourceId, name, publicationUrl, ...rest }) => ({
    sourceId: sourceId ?? "",
    name: name ?? "",
    link: publicationUrl ?? "",
    extra: Object.fromEntries(Object.entries(rest).filter((e): e is [string, string] => typeof e[1] === "string" && e[1] !== "")),
  }));
}

export function linkRows(proposal: DatasetDraft): LinkRow[] {
  return (proposal.links ?? []).map((l) => ({ url: l.url, label: l.label ?? "" }));
}

export function suggestionEditorValues(p: SuggestionDraft): EditorValues {
  return {
    kind: p.kind ?? "",
    existingSourceId: p.existingSourceId ?? "",
    institutionName: p.institutionName ?? "",
    institutionAcronym: p.institutionAcronym ?? "",
    institutionWebsite: p.institutionWebsite ?? "",
    institutionType: p.institutionType ?? "",
    publicationTitle: p.publicationTitle ?? "",
    publicationUrl: p.publicationUrl ?? "",
    publicationType: p.publicationType ?? "",
    publicationYear: p.publicationYear != null ? String(p.publicationYear) : "",
    notes: p.notes ?? "",
  };
}

/**
 * Map a schema error path ("sources.0.publicationUrl", "keywords.3") to the
 * form field that shows it. A source's link is its publicationUrl; a problem
 * with an older draft's hidden keys shows on that row's link.
 */
export function errorField(path: string): string {
  const row = /^(sources|links)\.(\d+)(?:\.(.+))?$/.exec(path);
  if (row) {
    const [, list, index, key] = row;
    if (list === "links") return `links.${index}.${key === "label" ? "label" : "url"}`;
    if (key === "name" || key === "sourceId") return `sources.${index}.name`;
    return `sources.${index}.publicationUrl`;
  }
  if (path === "sources") return "originalSourceNotApplicable";
  if (path === "links") return "links";
  if (path.startsWith("dataDictionary")) return "dataDictionary";
  if (path.startsWith("keywords")) return "keywords";
  return path;
}

export function errorsByField(errors: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [path, code] of Object.entries(errors)) out[errorField(path)] ??= code;
  return out;
}
