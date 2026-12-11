import { getTranslations } from "next-intl/server";
import type { Locale } from "@/i18n/routing";
import { hasCode } from "@/i18n/codes";
import { ScrollRegion } from "@/components/catalogue/scroll-region";
import { knownLicense } from "@/server/modules/contributions/licenses";
import type { DatasetDraft } from "@/server/modules/contributions/schemas";

/** Proposal fields in reading order. Sources and the data dictionary are shown separately. */
const FIELDS = [
  "title",
  "summary",
  "description",
  "useCases",
  "language",
  "categoryId",
  "subcategoryId",
  "keywords",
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
  "originalSourceNotApplicable",
  "links",
] as const satisfies readonly (keyof DatasetDraft)[];
type Field = (typeof FIELDS)[number];

type Names = { categoryNames: Record<string, string>; sourceNames: Record<string, string> };

async function formatters(locale: Locale, names: Names) {
  const fieldsT = await getTranslations({ locale, namespace: "Submit.fields" });
  const t = await getTranslations({ locale, namespace: "Admin.review" });
  const enums = await getTranslations({ locale, namespace: "Enums" });
  const label = (key: Field) => {
    const alias = key === "categoryId" ? "category" : key === "subcategoryId" ? "subcategory" : key;
    return hasCode(fieldsT, alias) ? fieldsT(alias as never) : key;
  };
  const value = (key: Field, d: DatasetDraft): string => {
    const v = d[key];
    if (v === undefined || v === null || v === "" || (Array.isArray(v) && v.length === 0)) return "";
    switch (key) {
      case "categoryId":
      case "subcategoryId":
        return names.categoryNames[v as string] ?? String(v);
      case "language":
        return hasCode(enums, `Language.${v}`) ? enums(`Language.${v}` as never) : String(v);
      case "licenseId":
        return v === "custom"
          ? fieldsT("licenseCustom")
          : v === "unknown"
            ? fieldsT("licenseUnknown")
            : (knownLicense(v as string)?.name ?? String(v));
      case "originalSourceNotApplicable":
        return v ? t("yes") : "";
      case "links":
        return (v as NonNullable<DatasetDraft["links"]>).map((l) => (l.label ? `${l.label}: ${l.url}` : l.url)).join("\n");
      default:
        return Array.isArray(v) ? v.join(", ") : String(v);
    }
  };
  return { label, value, t };
}

function Value({ text, empty }: { text: string; empty: string }) {
  return text ? (
    <span className="block max-h-64 overflow-y-auto break-words whitespace-pre-line">{text}</span>
  ) : (
    <span className="text-muted-foreground">{empty}</span>
  );
}

/** A new dataset's proposal, field by field. */
export async function ProposalFields({ proposal, locale, names }: { proposal: DatasetDraft; locale: Locale; names: Names }) {
  const { label, value, t } = await formatters(locale, names);
  const rows = FIELDS.map((key) => ({ key, text: value(key, proposal) })).filter((r) => r.text);
  return (
    <dl className="divide-y rounded-md border bg-card text-sm">
      {rows.map((r) => (
        <div key={r.key} className="grid gap-1 p-3 sm:grid-cols-[12rem_1fr] sm:gap-4">
          <dt className="font-medium">{label(r.key)}</dt>
          <dd>
            <Value text={r.text} empty={t("empty")} />
          </dd>
        </div>
      ))}
    </dl>
  );
}

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** An update's proposal against the live record: changed fields first, the rest behind a toggle. */
export async function ProposalDiff({
  current,
  proposal,
  locale,
  names,
}: {
  current: DatasetDraft;
  proposal: DatasetDraft;
  locale: Locale;
  names: Names;
}) {
  const { label, value, t } = await formatters(locale, names);
  const rows = FIELDS.map((key) => ({
    key,
    before: value(key, current),
    after: value(key, proposal),
    changed: !same(current[key], proposal[key]),
  }));
  const extra = [
    { key: "sources", changed: !same(current.sources, proposal.sources) },
    { key: "dataDictionary", changed: !same(current.dataDictionary, proposal.dataDictionary) },
  ].filter((x) => x.changed);
  const changed = rows.filter((r) => r.changed);
  const unchanged = rows.filter((r) => !r.changed && (r.before || r.after));

  const table = (list: typeof rows, regionLabel: string) => (
    <ScrollRegion label={regionLabel} className="rounded-md border bg-card">
      <table className="w-full text-left text-sm">
        <thead className="border-b bg-muted/50">
          <tr>
            <th scope="col" className="p-3 font-medium">
              {t("diff.field")}
            </th>
            <th scope="col" className="p-3 font-medium">
              {t("diff.before")}
            </th>
            <th scope="col" className="p-3 font-medium">
              {t("diff.after")}
            </th>
          </tr>
        </thead>
        <tbody className="divide-y align-top">
          {list.map((r) => (
            <tr key={r.key}>
              <th scope="row" className="p-3 font-medium">
                {label(r.key)}
              </th>
              <td className={r.changed ? "bg-destructive/5 p-3" : "p-3"}>
                <Value text={r.before} empty={t("empty")} />
              </td>
              <td className={r.changed ? "bg-primary/5 p-3" : "p-3"}>
                <Value text={r.after} empty={t("empty")} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </ScrollRegion>
  );

  return (
    <div className="space-y-4">
      {changed.length === 0 && extra.length === 0 ? <p className="text-sm text-muted-foreground">{t("diff.noChanges")}</p> : null}
      {changed.length ? table(changed, t("sections.changes")) : null}
      {extra.length ? (
        <p className="text-sm font-medium">
          {t("diff.alsoChanged", { fields: extra.map((x) => t(`fields.${x.key as "sources" | "dataDictionary"}`)).join(", ") })}
        </p>
      ) : null}
      {unchanged.length ? (
        <details>
          <summary className="cursor-pointer text-sm text-primary">{t("diff.showUnchanged")}</summary>
          <div className="mt-3">{table(unchanged, t("diff.unchanged"))}</div>
        </details>
      ) : null}
    </div>
  );
}
