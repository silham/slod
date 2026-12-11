/**
 * The dataset submission steps, which step shows each field, and what each
 * step needs before the submission can go to review. Pure: shared by the
 * wizard and its tests.
 */

export const STEPS = ["data", "description", "licence", "sources", "coverage", "review"] as const;
export type Step = (typeof STEPS)[number];

export function isStep(value: string): value is Step {
  return (STEPS as readonly string[]).includes(value);
}

const DESCRIPTION = new Set(["title", "summary", "description", "useCases", "language", "categoryId", "subcategoryId", "keywords"]);
const LICENCE = new Set(["licenseId", "licenseName", "licenseUrl", "attributionText", "redistributionNotes"]);

/** The step that shows a form field ("sources.2.name", "repositoryUrl", …). Form-wide errors have none. */
export function stepOf(field: string): Step | null {
  if (field === "_form") return null;
  if (field === "repositoryUrl" || field === "files" || field === "links" || field.startsWith("links.")) return "data";
  if (DESCRIPTION.has(field)) return "description";
  if (LICENCE.has(field)) return "licence";
  if (field === "originalSourceNotApplicable" || field.startsWith("sources")) return "sources";
  return "coverage";
}

/** Steps with at least one error, in step order. */
export function stepsWithErrors(errors: Record<string, string>): Step[] {
  const found = new Set(Object.keys(errors).map(stepOf));
  return STEPS.filter((s) => found.has(s));
}

/** A required item that is still missing: the field to point at and the label key under Submit.fields. */
export type Missing = { step: Step; field: string; label: string };

/**
 * Required items still missing, from the form's current values. Mirrors the
 * submit schema's rules; the server stays the authority and checks again.
 */
export function missingItems(values: Record<string, string>, opts: { dataComplete: boolean; dataLabel: string }): Missing[] {
  const has = (key: string) => Boolean(values[key]?.trim());
  const out: Missing[] = [];
  if (!opts.dataComplete) out.push({ step: "data", field: "data", label: opts.dataLabel });
  for (const [field, label] of [
    ["title", "title"],
    ["summary", "summary"],
    ["description", "description"],
    ["categoryId", "category"],
  ] as const) {
    if (!has(field)) out.push({ step: "description", field, label });
  }
  if (!has("licenseId")) out.push({ step: "licence", field: "licenseId", label: "licenseId" });
  else if (values.licenseId === "custom" && !has("licenseName")) out.push({ step: "licence", field: "licenseName", label: "licenseName" });
  else if (values.licenseId === "unknown" && !has("redistributionNotes")) {
    out.push({ step: "licence", field: "redistributionNotes", label: "redistributionNotes" });
  }
  const anySource = Object.keys(values).some((k) => /^sources\.\d+\.(name|publicationUrl)$/.test(k) && has(k));
  if (!anySource && values.originalSourceNotApplicable !== "on") {
    out.push({ step: "sources", field: "sources.0.name", label: "sourcesRequired" });
  }
  return out;
}

/** Whether a step has everything it requires. The optional coverage step and the review step are never "incomplete". */
export function stepComplete(step: Step, missing: Missing[]): boolean {
  return !missing.some((m) => m.step === step);
}
