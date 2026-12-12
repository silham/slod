/**
 * Row and column counts from a validation report, as the worker writes it
 * (`rowCount`, `columns`). Shared by the upload panel and the submission API.
 */
export function reportSummary(report: unknown): { rows: number | null; columns: number | null } {
  if (!report || typeof report !== "object") return { rows: null, columns: null };
  const r = report as Record<string, unknown>;
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
  return { rows: num(r.rowCount), columns: Array.isArray(r.columns) ? r.columns.length : null };
}
