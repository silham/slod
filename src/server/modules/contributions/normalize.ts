/**
 * Clean-up applied to a dataset proposal before it is validated and saved. The
 * web form and the API both go through it, so a proposal means the same thing
 * whichever way it arrived. Pure: no database, no framework.
 */

/** Licence fields that do not apply to the chosen licence, and are hidden in the form. */
export function hiddenByLicence(licenseId: unknown): string[] {
  if (licenseId === "custom") return ["redistributionNotes"];
  if (licenseId === "unknown") return ["licenseName", "licenseUrl"];
  if (typeof licenseId === "string" && licenseId) return ["licenseName", "licenseUrl", "redistributionNotes"];
  return [];
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** Trim strings and drop empty ones and nulls. Arrays, numbers and booleans are kept as they are. */
function withoutEmpty(input: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(input)) {
    if (value === undefined || value === null) continue;
    if (typeof value === "string") {
      const trimmed = value.trim();
      if (trimmed !== "") out[key] = trimmed;
      continue;
    }
    out[key] = value;
  }
  return out;
}

function cleanRows(value: unknown): unknown {
  if (!Array.isArray(value)) return value;
  return value.map((row) => (isRecord(row) ? withoutEmpty(row) : row)).filter((row) => !isRecord(row) || Object.keys(row).length > 0);
}

export function normalizeDatasetDraft(input: Record<string, unknown>): Record<string, unknown> {
  const out = withoutEmpty(input);
  if (Array.isArray(out.keywords)) {
    out.keywords = [
      ...new Set(
        out.keywords
          .filter((k): k is string => typeof k === "string")
          .map((k) => k.trim())
          .filter(Boolean),
      ),
    ];
  }
  if ("sources" in out) out.sources = cleanRows(out.sources);
  if ("links" in out) out.links = cleanRows(out.links);
  // "The original source does not apply" and a list of sources contradict each other: the flag wins.
  if (out.originalSourceNotApplicable === true) out.sources = [];
  // Fields the chosen licence hides must never keep stale values.
  for (const key of hiddenByLicence(out.licenseId)) delete out[key];
  return out;
}
