import { getTranslations } from "next-intl/server";
import type { Locale } from "@/i18n/routing";
import { Badge } from "@/components/ui/badge";

/**
 * Validation results, rendered from the codes the worker stores: the check key
 * and message are codes looked up in the `Quality` namespace, and `details`
 * hold only counts and column names. Results are grouped by file; the first
 * group holds the dataset-level checks (metadata, licence, links).
 *
 * A message that is not a known code is shown as written: that is either a
 * reviewer's finding or a result from before codes were used.
 */

export type CheckResultRow = {
  id: string;
  checkKey: string;
  severity: "REQUIRED" | "OPTIONAL";
  outcome: "PASS" | "WARN" | "FAIL" | "SKIPPED" | "ERROR";
  message: string | null;
  details?: unknown;
  distribution?: { id: string; title: string; format: string | null } | null;
};

type Loose = { (key: string, values?: Record<string, string | number>): string; has(key: string): boolean };

const OUTCOME_VARIANT = { PASS: "default", WARN: "warning", FAIL: "warning", ERROR: "outline", SKIPPED: "muted" } as const;
const LIST_KEYS = [
  "fields",
  "columns",
  "emptyColumns",
  "mostlyMissing",
  "missingFromFile",
  "notInDictionary",
  "mixedColumns",
  "mismatches",
  "duplicateColumnNames",
] as const;

/** The order checks are listed in: the worker writes a run's results in one statement, so time does not order them. */
const CHECK_ORDER = [
  "metadata_completeness",
  "license_information",
  "repository_availability",
  "source_url_availability",
  "file_integrity",
  "file_readability",
  "encoding",
  "schema_consistency",
  "column_types",
  "missing_values",
  "duplicate_records",
  "date_validity",
  "numeric_anomalies",
  "manual_finding",
];

function sortKey(r: CheckResultRow): [string, number] {
  const entry = asRecord(r.details).entry;
  const index = CHECK_ORDER.indexOf(r.checkKey);
  return [typeof entry === "string" ? entry : "", index === -1 ? CHECK_ORDER.length : index];
}

function compareResults(a: CheckResultRow, b: CheckResultRow): number {
  const [ea, ia] = sortKey(a);
  const [eb, ib] = sortKey(b);
  return ea === eb ? ia - ib : ea < eb ? -1 : 1;
}

export async function CheckResults({
  locale,
  results,
  label,
  showSeverity = false,
}: {
  locale: Locale;
  results: CheckResultRow[];
  label: string;
  showSeverity?: boolean;
}) {
  const q = (await getTranslations({ locale, namespace: "Quality" })) as unknown as Loose;
  const enums = await getTranslations({ locale, namespace: "Enums" });
  const list = new Intl.ListFormat(locale, { style: "short", type: "conjunction" });

  const groups = new Map<string, { title: string; rows: CheckResultRow[] }>();
  for (const r of [...results].sort(compareResults)) {
    const key = r.distribution?.id ?? "";
    const title = r.distribution
      ? `${r.distribution.title}${r.distribution.format ? ` (${r.distribution.format})` : ""}`
      : q("datasetLevel");
    const group = groups.get(key) ?? { title, rows: [] };
    group.rows.push(r);
    groups.set(key, group);
  }
  const ordered = [...groups.entries()].sort(([a], [b]) => (a === "" ? -1 : b === "" ? 1 : 0));

  return (
    <div className="space-y-4">
      {ordered.map(([key, group]) => (
        <section key={key || "dataset"} aria-label={`${label}: ${group.title}`} className="rounded-md border">
          <h3 className="border-b px-4 py-2 text-sm font-semibold break-words">{group.title}</h3>
          <ul className="divide-y">
            {group.rows.map((r) => {
              const lines = detailLines(q, list, r);
              return (
                <li key={r.id} className="grid gap-1 px-4 py-3 text-sm sm:grid-cols-[12rem_6rem_1fr] sm:gap-4">
                  <span className="font-medium">
                    {q.has(`checks.${r.checkKey}`) ? q(`checks.${r.checkKey}`) : r.checkKey}
                    {showSeverity ? (
                      <span className="block text-xs font-normal text-muted-foreground">{q(`severity.${r.severity}`)}</span>
                    ) : null}
                  </span>
                  <span>
                    <Badge variant={OUTCOME_VARIANT[r.outcome]}>{enums(`ValidationOutcome.${r.outcome}`)}</Badge>
                  </span>
                  <span className="min-w-0 text-muted-foreground">
                    <span className="block break-words whitespace-pre-line text-foreground">{messageText(q, r)}</span>
                    {lines.map((line) => (
                      <span key={line} className="mt-1 block text-xs break-words">
                        {line}
                      </span>
                    ))}
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}

function asRecord(details: unknown): Record<string, unknown> {
  return details && typeof details === "object" && !Array.isArray(details) ? (details as Record<string, unknown>) : {};
}

function messageText(q: Loose, r: CheckResultRow): string {
  if (!r.message) return q("messages.unknown");
  if (r.checkKey === "manual_finding") return r.message;
  // An unknown code (a worker newer than these messages) gets the fallback; other text is shown as written.
  if (!q.has(`messages.${r.message}`)) return /^[a-z0-9_]+$/.test(r.message) ? q("messages.unknown") : r.message;
  const values: Record<string, number> = {};
  for (const [k, v] of Object.entries(asRecord(r.details))) if (typeof v === "number") values[k] = v;
  try {
    return q(`messages.${r.message}`, values);
  } catch {
    return q("messages.unknown");
  }
}

function names(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((v) => (typeof v === "string" ? v : v && typeof v === "object" && "name" in v ? String((v as { name: unknown }).name) : ""))
    .filter(Boolean);
}

function detailLines(q: Loose, list: Intl.ListFormat, r: CheckResultRow): string[] {
  if (r.checkKey === "manual_finding") return [];
  const d = asRecord(r.details);
  const lines: string[] = [];
  if (typeof d.entry === "string") lines.push(q("details.entry", { name: d.entry }));
  for (const key of LIST_KEYS) {
    let items = names(d[key]);
    if (key === "fields") items = items.map((f) => (q.has(`fields.${f}`) ? q(`fields.${f}`) : f));
    if (items.length > 0) lines.push(q(`details.${key}`, { list: list.format(items) }));
  }
  if (typeof d.raggedRows === "number") lines.push(q("details.raggedRows", { count: d.raggedRows }));
  if (typeof d.unnamedColumns === "number") lines.push(q("details.unnamedColumns", { count: d.unnamedColumns }));
  if (d.sampled === true) lines.push(q("details.sampled"));
  return lines;
}

/** One-line counts for a run, from the summary the worker stores. */
export async function RunSummary({ locale, summary }: { locale: Locale; summary: unknown }) {
  const q = await getTranslations({ locale, namespace: "Quality" });
  const s = asRecord(summary);
  const n = (k: string) => (typeof s[k] === "number" ? (s[k] as number) : 0);
  return (
    <>{q("summary", { passed: n("passed"), warnings: n("warnings"), failed: n("failed"), errors: n("errors"), skipped: n("skipped") })}</>
  );
}
