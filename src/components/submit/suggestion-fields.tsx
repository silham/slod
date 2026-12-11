"use client";

import { useTranslations } from "next-intl";
import { Fieldset, SelectField, TextArea, TextInput } from "@/components/forms/fields";
import type { EditorValues } from "@/server/modules/contributions/editor-values";
import { INSTITUTION_TYPES, PUBLICATION_TYPES, SUGGESTION_KINDS } from "@/server/modules/contributions/constants";

export function SuggestionFields({
  values,
  errors,
  sources,
}: {
  values: EditorValues;
  errors: Record<string, string>;
  sources: { id: string; name: string; acronym: string | null }[];
}) {
  const t = useTranslations("Submit");
  const f = useTranslations("Submit.fields");
  const enums = useTranslations("Enums");
  const v = (key: string) => (typeof values[key] === "string" ? (values[key] as string) : "");
  const common = (name: string) => ({ name, defaultValue: v(name), error: errors[name] });

  return (
    <div className="space-y-6">
      <Fieldset legend={t("steps.suggestion")}>
        <SelectField
          {...common("kind")}
          label={f("kind")}
          required
          placeholder=""
          options={SUGGESTION_KINDS.map((k) => ({ value: k, label: enums(`SuggestionKind.${k}`) }))}
        />
        <SelectField
          {...common("existingSourceId")}
          label={f("existingSourceId")}
          placeholder={f("newInstitution")}
          options={sources.map((s) => ({ value: s.id, label: s.acronym ? `${s.name} (${s.acronym})` : s.name }))}
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <TextInput {...common("institutionName")} label={f("institutionName")} />
          <TextInput {...common("institutionAcronym")} label={f("institutionAcronym")} />
          <TextInput {...common("institutionWebsite")} label={f("institutionWebsite")} type="url" inputMode="url" />
          <SelectField
            {...common("institutionType")}
            label={f("institutionType")}
            placeholder={f("chooseType")}
            options={INSTITUTION_TYPES.map((k) => ({ value: k, label: enums(`InstitutionType.${k}`) }))}
          />
        </div>
      </Fieldset>
      <Fieldset legend={f("publicationTitle")}>
        <TextInput {...common("publicationTitle")} label={f("publicationTitle")} />
        <div className="grid gap-4 sm:grid-cols-3">
          <TextInput {...common("publicationUrl")} label={f("publicationUrl")} type="url" inputMode="url" className="sm:col-span-2" />
          <TextInput {...common("publicationYear")} label={f("publicationYear")} inputMode="numeric" maxLength={4} />
        </div>
        <SelectField
          {...common("publicationType")}
          label={f("publicationType")}
          placeholder={f("chooseType")}
          options={PUBLICATION_TYPES.map((k) => ({ value: k, label: enums(`PublicationType.${k}`) }))}
        />
        <TextArea {...common("notes")} label={f("notes")} rows={4} />
      </Fieldset>
    </div>
  );
}
