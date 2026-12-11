"use client";

import { useContext, useId, useState } from "react";
import { X } from "lucide-react";
import { useTranslations } from "next-intl";
import { CheckboxField, FormIdContext, SelectField, TextArea, TextInput, useErrorText } from "@/components/forms/fields";
import { guessProviderOf } from "@/lib/hosting";
import type { EditorValues, LinkRow, SourceRow } from "@/server/modules/contributions/editor-values";
import { DATA_LANGUAGES } from "@/server/modules/contributions/constants";
import { parseDictionaryText } from "@/server/modules/contributions/form";
import { KNOWN_LICENSES } from "@/server/modules/contributions/licenses";
import { AddRowButton, RowShell, useRows } from "./repeatable-list";

export type DatasetOptions = {
  categories: { id: string; name: string; children: { id: string; name: string }[] }[];
  sources: { id: string; name: string; acronym: string | null }[];
};

/** Which fields were filled from the repository's own metadata, and from where. */
export type Retrieved = { provider: string; keys: string[] } | null;

type StepProps = { values: EditorValues; errors: Record<string, string> };

function useField({ values, errors }: StepProps) {
  const v = (key: string) => (typeof values[key] === "string" ? (values[key] as string) : "");
  return (name: string) => ({ name, defaultValue: v(name), error: errors[name] });
}

/** A section inside a step: a quiet heading and its fields. */
function Group({ title, hint, children }: { title?: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="space-y-4">
      {title ? (
        <div>
          <h3 className="text-sm font-semibold">{title}</h3>
          {hint ? <p className="mt-1 text-sm text-muted-foreground">{hint}</p> : null}
        </div>
      ) : null}
      {children}
    </div>
  );
}

/** Optional fields, folded away until wanted. Open when something in it is filled or wrong. */
function More({ summary, open, children }: { summary: string; open: boolean; children: React.ReactNode }) {
  return (
    <details open={open || undefined} className="rounded-md border bg-background">
      <summary className="cursor-pointer px-4 py-3 text-sm font-medium text-primary">{summary}</summary>
      <div className="space-y-4 border-t p-4">{children}</div>
    </details>
  );
}

const anyOf = (keys: string[], { values, errors }: StepProps) =>
  keys.some((k) => (typeof values[k] === "string" && values[k] !== "") || Boolean(errors[k]));

// ── Step 1: other platforms ──────────────────────────────────────────────────

export function LinksFields({ rows: initial, errors }: { rows: LinkRow[]; errors: Record<string, string> }) {
  const t = useTranslations("Submit.wizard.links");
  const errorText = useErrorText();
  const list = useRows(initial, () => ({ url: "", label: "" }));
  const id = useId();
  return (
    <Group title={t("heading")} hint={t("hint")}>
      {list.rows.length ? (
        <div className="space-y-3">
          {list.rows.map(({ key, row }, i) => (
            <RowShell
              key={key}
              id={`${id}-${key}`}
              legend={t("row", { n: i + 1 })}
              removeLabel={t("remove", { n: i + 1 })}
              onRemove={() => list.remove(key)}
            >
              <LinkRowFields index={i} row={row} errors={errors} />
            </RowShell>
          ))}
        </div>
      ) : null}
      {errors.links ? <p className="text-xs font-medium text-destructive">{errorText(errors.links)}</p> : null}
      <div>
        <AddRowButton onClick={list.add} disabled={!list.canAdd}>
          {list.rows.length ? t("addAnother") : t("add")}
        </AddRowButton>
      </div>
    </Group>
  );
}

function hostOf(value: string): string | null {
  try {
    return new URL(value.trim()).hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
}

function LinkRowFields({ index, row, errors }: { index: number; row: LinkRow; errors: Record<string, string> }) {
  const t = useTranslations("Submit.wizard.links");
  const enums = useTranslations("Enums.HostingProvider");
  const [url, setUrl] = useState(row.url);
  const provider = guessProviderOf(url);
  const place = provider && provider !== "HTTP" ? enums(provider) : provider ? hostOf(url) : null;
  return (
    <div className="grid gap-4 sm:grid-cols-[2fr_1fr]">
      <TextInput
        name={`links.${index}.url`}
        label={t("url")}
        type="url"
        inputMode="url"
        placeholder="https://"
        defaultValue={row.url}
        onChange={(e) => setUrl(e.target.value)}
        hint={place ? t("detected", { place }) : undefined}
        error={errors[`links.${index}.url`]}
      />
      <TextInput
        name={`links.${index}.label`}
        label={t("label")}
        defaultValue={row.label}
        error={errors[`links.${index}.label`]}
        maxLength={100}
      />
    </div>
  );
}

// ── Step 2: description ──────────────────────────────────────────────────────

export function DescriptionStep({
  options,
  retrieved,
  image,
  ...props
}: StepProps & { options: DatasetOptions; retrieved: Retrieved; image: React.ReactNode }) {
  const f = useTranslations("Submit.fields");
  const t = useTranslations("Submit.wizard");
  const enums = useTranslations("Enums");
  const field = useField(props);
  const fromRepo = (key: string, hint?: string) =>
    retrieved?.keys.includes(key) ? [hint, t("fromProvider", { provider: retrieved.provider })].filter(Boolean).join(" ") : hint;
  const language = typeof props.values.language === "string" && props.values.language ? props.values.language : "en";

  return (
    <div className="space-y-8">
      <Group>
        <TextInput {...field("title")} label={f("title")} hint={fromRepo("title")} required maxLength={200} />
        <SummaryInput {...field("summary")} />
        <TextArea
          {...field("description")}
          label={f("description")}
          hint={fromRepo("description", f("descriptionHint"))}
          required
          rows={10}
        />
      </Group>

      <Group title={t("classification")}>
        <div className="grid gap-4 sm:grid-cols-2">
          <SelectField
            {...field("categoryId")}
            label={f("category")}
            required
            placeholder={f("chooseCategory")}
            options={options.categories.map((c) => ({ value: c.id, label: c.name }))}
          />
          <SelectField
            {...field("subcategoryId")}
            label={f("subcategory")}
            placeholder={f("noSubcategory")}
            groups={options.categories
              .filter((c) => c.children.length > 0)
              .map((c) => ({ label: c.name, options: c.children.map((s) => ({ value: s.id, label: s.name })) }))}
          />
        </div>
        <KeywordsInput {...field("keywords")} hint={fromRepo("keywords", f("keywordsHint"))} />
      </Group>

      {image}

      <More summary={t("moreDetails")} open={anyOf(["useCases"], props) || language !== "en"}>
        <TextArea {...field("useCases")} label={f("useCases")} rows={3} />
        <SelectField
          {...field("language")}
          defaultValue={language}
          label={f("language")}
          options={DATA_LANGUAGES.map((l) => ({ value: l, label: enums(`Language.${l}`) }))}
          className="sm:max-w-xs"
        />
      </More>
    </div>
  );
}

const SUMMARY_MAX = 300;

function SummaryInput({ name, defaultValue, error }: { name: string; defaultValue: string; error?: string }) {
  const f = useTranslations("Submit.fields");
  const t = useTranslations("Submit.wizard");
  const [length, setLength] = useState(defaultValue.length);
  const hint = length > SUMMARY_MAX - 60 ? `${f("summaryHint")} ${t("characters", { count: length, max: SUMMARY_MAX })}` : f("summaryHint");
  return (
    <TextInput
      name={name}
      defaultValue={defaultValue}
      error={error}
      label={f("summary")}
      hint={hint}
      required
      maxLength={SUMMARY_MAX}
      onChange={(e) => setLength(e.target.value.length)}
    />
  );
}

const splitKeywords = (v: string) => [
  ...new Set(
    v
      .split(",")
      .map((k) => k.trim())
      .filter(Boolean),
  ),
];

/** A comma-separated field, with each keyword also shown as a chip that can be removed. */
function KeywordsInput({ name, defaultValue, error, hint }: { name: string; defaultValue: string; error?: string; hint?: string }) {
  const f = useTranslations("Submit.fields");
  const t = useTranslations("Submit.wizard");
  const [value, setValue] = useState(defaultValue);
  // Retrieved metadata can arrive while the page is open: take it, unless the keywords were edited.
  const [initial, setInitial] = useState(defaultValue);
  if (defaultValue !== initial) {
    setInitial(defaultValue);
    if (value === initial) setValue(defaultValue);
  }
  const keywords = splitKeywords(value);
  return (
    <div>
      <TextInput
        name={name}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        error={error}
        label={f("keywords")}
        hint={hint}
        recommended
      />
      {keywords.length ? (
        <ul className="mt-2 flex flex-wrap gap-2" aria-label={f("keywords")}>
          {keywords.map((k) => (
            <li key={k} className="flex items-center gap-1 rounded-sm border bg-secondary py-0.5 pr-1 pl-2 text-xs">
              {k}
              <button
                type="button"
                className="rounded-sm p-0.5 text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                aria-label={t("removeKeyword", { keyword: k })}
                onClick={(e) => {
                  setValue(keywords.filter((x) => x !== k).join(", "));
                  // Autosave listens for input events: removing a chip is an edit too.
                  e.currentTarget.dispatchEvent(new Event("input", { bubbles: true }));
                }}
              >
                <X className="size-3" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

// ── Step 3: licence ──────────────────────────────────────────────────────────

export function LicenceStep({
  licenseSuggestion,
  ...props
}: StepProps & { licenseSuggestion: { id: string; name: string; hint: string } | null }) {
  const f = useTranslations("Submit.fields");
  const t = useTranslations("Submit");
  const w = useTranslations("Submit.wizard");
  const field = useField(props);
  const [licence, setLicence] = useState(typeof props.values.licenseId === "string" ? props.values.licenseId : "");
  const known = KNOWN_LICENSES.find((l) => l.id === licence);

  return (
    <div className="space-y-6">
      {licenseSuggestion ? (
        <p role="note" className="rounded-md bg-muted p-3 text-sm">
          {t("repository.licenseHint", { licence: licenseSuggestion.hint })}
        </p>
      ) : null}
      <SelectField
        {...field("licenseId")}
        label={f("licenseId")}
        required
        placeholder={f("chooseLicense")}
        onChange={(e) => setLicence(e.target.value)}
        options={[
          ...KNOWN_LICENSES.map((l) => ({ value: l.id, label: `${l.name} (${l.id})` })),
          { value: "custom", label: f("licenseCustom") },
          { value: "unknown", label: f("licenseUnknown") },
        ]}
      />
      {known ? (
        <p className="text-sm text-muted-foreground">
          {w.rich("licenceKnown", {
            link: (chunks) => (
              <a href={known.url} target="_blank" rel="noopener noreferrer" className="text-primary underline underline-offset-4">
                {chunks}
              </a>
            ),
          })}
        </p>
      ) : null}

      {/* Hidden, not removed: what was typed comes back if the choice changes back. The server drops values that do not apply. */}
      <div hidden={licence !== "custom"} className="space-y-4 rounded-md border bg-background p-4">
        <p className="text-sm text-muted-foreground">{w("licenceCustomIntro")}</p>
        <div className="grid gap-4 sm:grid-cols-2">
          <TextInput {...field("licenseName")} label={f("licenseName")} required />
          <TextInput {...field("licenseUrl")} label={f("licenseUrl")} type="url" inputMode="url" />
        </div>
      </div>
      <div hidden={licence !== "unknown"} className="rounded-md border bg-background p-4">
        <TextArea {...field("redistributionNotes")} label={f("redistributionNotes")} hint={w("unknownLicenceHint")} required rows={4} />
      </div>

      <More summary={w("addAttribution")} open={anyOf(["attributionText"], props)}>
        <TextArea {...field("attributionText")} label={f("attributionText")} hint={w("attributionHint")} rows={2} />
      </More>
    </div>
  );
}

// ── Step 4: sources ──────────────────────────────────────────────────────────

const registryLabel = (s: { name: string; acronym: string | null }) => (s.acronym ? `${s.name} (${s.acronym})` : s.name);

export function SourcesStep({
  rows: initial,
  notApplicable: initialNotApplicable,
  errors,
  sources,
}: {
  rows: SourceRow[];
  notApplicable: boolean;
  errors: Record<string, string>;
  sources: DatasetOptions["sources"];
}) {
  const f = useTranslations("Submit.fields");
  const t = useTranslations("Submit.wizard.sources");
  const [notApplicable, setNotApplicable] = useState(initialNotApplicable);
  const list = useRows(initial, () => ({ sourceId: "", name: "", link: "", extra: {} }), { startWithOne: true });
  const id = useId();
  const listId = `${id}-registry`;

  return (
    <div className="space-y-6">
      <div hidden={notApplicable} className="space-y-3">
        <datalist id={listId}>
          {sources.map((s) => (
            <option key={s.id} value={registryLabel(s)} />
          ))}
        </datalist>
        {list.rows.map(({ key, row }, i) => (
          <RowShell
            key={key}
            id={`${id}-${key}`}
            legend={t("row", { n: i + 1 })}
            removeLabel={t("remove", { n: i + 1 })}
            onRemove={() => list.remove(key)}
          >
            <SourceRowFields index={i} row={row} errors={errors} sources={sources} listId={listId} />
          </RowShell>
        ))}
        <div>
          <AddRowButton onClick={list.add} disabled={!list.canAdd}>
            {list.rows.length ? t("addAnother") : t("add")}
          </AddRowButton>
        </div>
      </div>
      <CheckboxField
        name="originalSourceNotApplicable"
        label={f("originalSourceNotApplicable")}
        defaultChecked={initialNotApplicable}
        onChange={(e) => setNotApplicable(e.target.checked)}
        error={errors.originalSourceNotApplicable}
      />
    </div>
  );
}

function SourceRowFields({
  index,
  row,
  errors,
  sources,
  listId,
}: {
  index: number;
  row: SourceRow;
  errors: Record<string, string>;
  sources: DatasetOptions["sources"];
  listId: string;
}) {
  const t = useTranslations("Submit.wizard.sources");
  const form = useContext(FormIdContext);
  const match = (name: string) => {
    const n = name.trim().toLowerCase();
    return n ? (sources.find((s) => registryLabel(s).toLowerCase() === n || s.name.toLowerCase() === n)?.id ?? "") : "";
  };
  // A registry match spares the reviewer matching the name by hand. A stored id
  // whose source is no longer offered stays: the server checks it on submit.
  const [sourceId, setSourceId] = useState(row.sourceId);
  const base = `sources.${index}`;
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <TextInput
        name={`${base}.name`}
        label={t("name")}
        list={listId}
        autoComplete="off"
        defaultValue={row.name}
        onChange={(e) => setSourceId(match(e.target.value))}
        hint={sourceId ? t("matched") : t("nameHint")}
        error={errors[`${base}.name`]}
      />
      <TextInput
        name={`${base}.publicationUrl`}
        label={t("link")}
        hint={t("linkHint")}
        type="url"
        inputMode="url"
        placeholder="https://"
        defaultValue={row.link}
        error={errors[`${base}.publicationUrl`]}
      />
      <input type="hidden" form={form} name={`${base}.sourceId`} value={sourceId} />
      {/* Details an older draft recorded, kept as they were. */}
      {Object.entries(row.extra).map(([k, v]) => (
        <input key={k} type="hidden" form={form} name={`${base}.${k}`} value={v} />
      ))}
    </div>
  );
}

// ── Step 5: coverage and method ──────────────────────────────────────────────

export function CoverageStep(props: StepProps) {
  const f = useTranslations("Submit.fields");
  const t = useTranslations("Submit.wizard");
  const field = useField(props);
  return (
    <div className="space-y-8">
      <Group title={t("coverageTitle")}>
        <div className="grid gap-4 sm:grid-cols-3">
          <TextInput {...field("issuedDate")} label={f("issuedDate")} type="date" />
          <TextInput {...field("temporalStart")} label={f("temporalStart")} type="date" recommended />
          <TextInput {...field("temporalEnd")} label={f("temporalEnd")} type="date" recommended />
        </div>
        <TextInput {...field("geographicCoverage")} label={f("geographicCoverage")} hint={t("geographicHint")} recommended />
      </Group>

      <Group title={t("methodTitle")}>
        <TextArea {...field("extractionMethod")} label={f("extractionMethod")} recommended rows={4} />
        <TextArea {...field("limitations")} label={f("limitations")} recommended rows={3} />
        <DictionaryInput {...field("dataDictionary")} />
      </Group>

      <More
        summary={t("moreMethodology")}
        open={anyOf(
          ["temporalCoverageNote", "spatialGranularity", "transformationProcess", "cleaningProcedures", "assumptions", "knownIssues"],
          props,
        )}
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <TextInput {...field("temporalCoverageNote")} label={f("temporalCoverageNote")} />
          <TextInput {...field("spatialGranularity")} label={f("spatialGranularity")} />
        </div>
        <TextArea {...field("transformationProcess")} label={f("transformationProcess")} rows={3} />
        <TextArea {...field("cleaningProcedures")} label={f("cleaningProcedures")} rows={3} />
        <TextArea {...field("assumptions")} label={f("assumptions")} rows={3} />
        <TextArea {...field("knownIssues")} label={f("knownIssues")} rows={3} />
      </More>
    </div>
  );
}

/** The data dictionary as text, one column per line, with a live table of what it will record. */
function DictionaryInput({ name, defaultValue, error }: { name: string; defaultValue: string; error?: string }) {
  const f = useTranslations("Submit.fields");
  const t = useTranslations("Submit.wizard.dictionary");
  const [text, setText] = useState(defaultValue);
  const rows = parseDictionaryText(text) ?? [];
  return (
    <div className="space-y-3">
      <TextArea
        name={name}
        defaultValue={defaultValue}
        error={error}
        onChange={(e) => setText(e.target.value)}
        label={f("dataDictionary")}
        hint={t("hint")}
        recommended
        rows={6}
        className="[&_textarea]:font-mono"
        spellCheck={false}
        placeholder={t("placeholder")}
      />
      {rows.length ? (
        <div className="overflow-x-auto rounded-md border">
          <table className="w-full text-left text-xs">
            <caption className="sr-only">{t("preview")}</caption>
            <thead className="border-b bg-muted/50">
              <tr>
                <th scope="col" className="p-2 font-medium">
                  {t("column")}
                </th>
                <th scope="col" className="p-2 font-medium">
                  {t("type")}
                </th>
                <th scope="col" className="p-2 font-medium">
                  {t("description")}
                </th>
                <th scope="col" className="p-2 font-medium">
                  {t("units")}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {rows.slice(0, 50).map((r, i) => (
                <tr key={i}>
                  <td className="p-2 font-mono">{r.name}</td>
                  <td className="p-2 font-mono">{r.type}</td>
                  <td className="p-2">{r.description}</td>
                  <td className="p-2">{r.units}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
}
