import "server-only";
import { REVIEW_CHECKLIST } from "./checklist";

/**
 * The review form's fields as decision input, for `decisionSchema` to
 * validate. Field names mirror the schema's paths ("checklist.relevance",
 * "sources.0.newSource.name") so returned errors land on the right control.
 */
export function decisionFromForm(form: FormData): Record<string, unknown> {
  const text = (key: string) => {
    const v = form.get(key);
    return typeof v === "string" && v.trim() ? v.trim() : undefined;
  };
  const checklist: Record<string, { passed: boolean }> = {};
  for (const key of REVIEW_CHECKLIST) {
    if (form.has(`checklist.${key}`)) checklist[key] = { passed: form.get(`checklist.${key}`) === "on" };
  }
  // Every checklist item the form showed arrives as a hidden "shown" marker, so unticked items are recorded as not passed.
  for (const key of form.getAll("checklistShown")) {
    if (typeof key === "string" && (REVIEW_CHECKLIST as readonly string[]).includes(key) && !checklist[key])
      checklist[key] = { passed: false };
  }

  const sources: Record<string, unknown>[] = [];
  for (let index = 0; index < 10; index++) {
    const mode = text(`sources.${index}.mode`);
    if (!mode) continue;
    const entry: Record<string, unknown> = { index, publicationType: text(`sources.${index}.publicationType`) };
    if (mode === "existing") entry.sourceId = text(`sources.${index}.sourceId`);
    if (mode === "new") {
      entry.newSource = {
        name: text(`sources.${index}.newSource.name`) ?? "",
        acronym: text(`sources.${index}.newSource.acronym`),
        website: text(`sources.${index}.newSource.website`),
        institutionType: text(`sources.${index}.newSource.institutionType`),
      };
    }
    sources.push(entry);
  }

  return {
    decision: text("decision"),
    publicNote: text("publicNote"),
    internalNote: text("internalNote"),
    verificationLevel: text("verificationLevel"),
    checklist,
    sources,
  };
}
