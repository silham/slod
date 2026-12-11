"use client";

import { useTranslations } from "next-intl";
import { CheckboxField, Fieldset, SelectField, TextArea, TextInput } from "@/components/forms/fields";
import type { EditorValues } from "@/server/modules/contributions/editor-values";
import { DATA_LANGUAGES } from "@/server/modules/contributions/constants";
import { KNOWN_LICENSES } from "@/server/modules/contributions/licenses";

export type DatasetOptions = {
  categories: { id: string; name: string; children: { id: string; name: string }[] }[];
  sources: { id: string; name: string; acronym: string | null }[];
};

const LANGUAGES = DATA_LANGUAGES;

export function DatasetFields({
  values,
  errors,
  options,
  licenseSuggestion,
}: {
  values: EditorValues;
  errors: Record<string, string>;
  options: DatasetOptions;
  licenseSuggestion: { id: string; name: string; hint: string } | null;
}) {
  const t = useTranslations("Submit");
  const f = useTranslations("Submit.fields");
  const enums = useTranslations("Enums");
  const v = (key: string) => (typeof values[key] === "string" ? (values[key] as string) : "");
  const common = (name: string) => ({ name, defaultValue: v(name), error: errors[name] });

  return (
    <div className="space-y-6">
      <Fieldset legend={t("steps.details")}>
        <TextInput {...common("title")} label={f("title")} required maxLength={200} />
        <TextInput {...common("summary")} label={f("summary")} hint={f("summaryHint")} required maxLength={300} />
        <TextArea {...common("description")} label={f("description")} hint={f("descriptionHint")} required rows={8} />
        <TextArea {...common("useCases")} label={f("useCases")} rows={3} />
        <div className="grid gap-4 sm:grid-cols-2">
          <SelectField
            {...common("categoryId")}
            label={f("category")}
            required
            placeholder={f("chooseCategory")}
            options={options.categories.map((c) => ({ value: c.id, label: c.name }))}
          />
          <SelectField
            {...common("subcategoryId")}
            label={f("subcategory")}
            placeholder={f("noSubcategory")}
            groups={options.categories
              .filter((c) => c.children.length > 0)
              .map((c) => ({ label: c.name, options: c.children.map((s) => ({ value: s.id, label: s.name })) }))}
          />
          <SelectField
            {...common("language")}
            label={f("language")}
            placeholder=""
            options={LANGUAGES.map((l) => ({ value: l, label: enums(`Language.${l}`) }))}
          />
          <TextInput {...common("keywords")} label={f("keywords")} hint={f("keywordsHint")} recommended />
        </div>
      </Fieldset>

      <Fieldset legend={t("steps.licence")}>
        {licenseSuggestion ? (
          <p role="note" className="rounded-md bg-muted p-3 text-sm">
            {t("repository.licenseHint", { licence: licenseSuggestion.hint })}
          </p>
        ) : null}
        <SelectField
          {...common("licenseId")}
          label={f("licenseId")}
          required
          placeholder={f("chooseLicense")}
          options={[
            ...KNOWN_LICENSES.map((l) => ({ value: l.id, label: `${l.name} (${l.id})` })),
            { value: "custom", label: f("licenseCustom") },
            { value: "unknown", label: f("licenseUnknown") },
          ]}
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <TextInput {...common("licenseName")} label={f("licenseName")} />
          <TextInput {...common("licenseUrl")} label={f("licenseUrl")} type="url" inputMode="url" />
        </div>
        <TextArea {...common("attributionText")} label={f("attributionText")} rows={2} />
        <TextArea {...common("redistributionNotes")} label={f("redistributionNotes")} hint={f("redistributionNotesHint")} rows={3} />
      </Fieldset>

      <Fieldset legend={t("steps.sources")}>
        <SelectField
          {...common("source.sourceId")}
          label={f("sourceId")}
          placeholder={f("chooseSource")}
          options={options.sources.map((s) => ({ value: s.id, label: s.acronym ? `${s.name} (${s.acronym})` : s.name }))}
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <TextInput {...common("source.name")} label={f("sourceName")} />
          <TextInput {...common("source.url")} label={f("sourceUrl")} type="url" inputMode="url" />
          <TextInput {...common("source.publicationTitle")} label={f("publicationTitle")} />
          <TextInput {...common("source.publicationUrl")} label={f("publicationUrl")} type="url" inputMode="url" />
          <TextInput {...common("source.pageReference")} label={f("pageReference")} />
          <TextInput {...common("source.tableReference")} label={f("tableReference")} />
        </div>
        <CheckboxField
          name="originalSourceNotApplicable"
          label={f("originalSourceNotApplicable")}
          defaultChecked={values.originalSourceNotApplicable === true}
          error={errors.originalSourceNotApplicable}
        />
      </Fieldset>

      <Fieldset legend={t("steps.coverage")}>
        <div className="grid gap-4 sm:grid-cols-3">
          <TextInput {...common("issuedDate")} label={f("issuedDate")} type="date" />
          <TextInput {...common("temporalStart")} label={f("temporalStart")} type="date" recommended />
          <TextInput {...common("temporalEnd")} label={f("temporalEnd")} type="date" recommended />
        </div>
        <TextInput {...common("temporalCoverageNote")} label={f("temporalCoverageNote")} />
        <div className="grid gap-4 sm:grid-cols-2">
          <TextInput {...common("geographicCoverage")} label={f("geographicCoverage")} recommended />
          <TextInput {...common("spatialGranularity")} label={f("spatialGranularity")} />
        </div>
      </Fieldset>

      <Fieldset legend={t("steps.methodology")}>
        <TextArea {...common("extractionMethod")} label={f("extractionMethod")} recommended />
        <TextArea {...common("transformationProcess")} label={f("transformationProcess")} />
        <TextArea {...common("cleaningProcedures")} label={f("cleaningProcedures")} />
        <TextArea {...common("assumptions")} label={f("assumptions")} rows={3} />
        <TextArea {...common("limitations")} label={f("limitations")} recommended rows={3} />
        <TextArea {...common("knownIssues")} label={f("knownIssues")} rows={3} />
        <TextArea
          {...common("dataDictionary")}
          label={f("dataDictionary")}
          hint={f("dataDictionaryHint")}
          recommended
          rows={6}
          className="font-mono"
          spellCheck={false}
        />
      </Fieldset>
    </div>
  );
}
