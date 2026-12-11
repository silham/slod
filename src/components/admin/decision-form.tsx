"use client";

import { useActionState, useState } from "react";
import { useTranslations } from "next-intl";
import { CheckboxField, Fieldset, SelectField, TextArea, TextInput, useErrorText } from "@/components/forms/fields";
import { submitWithoutReset } from "@/components/forms/use-action-submit";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { decideAction, type ReviewFormState } from "@/server/actions/review";
import { INSTITUTION_TYPES, PUBLICATION_TYPES } from "@/server/modules/contributions/constants";
import { APPROVAL_LEVELS, type ChecklistKey } from "@/server/modules/review/checklist";

export type ResolutionPrompt = {
  index: number;
  needsSource: boolean;
  needsPublicationType: boolean;
  name: string | null;
  url: string | null;
  publicationTitle: string | null;
  publicationUrl: string | null;
};

type Props = {
  id: string;
  locale: string;
  checklist: readonly ChecklistKey[];
  isDataset: boolean;
  isUpdate: boolean;
  canApprove: boolean;
  resolution: ResolutionPrompt[];
  sourceOptions: { id: string; name: string; acronym: string | null }[];
};

const initial: ReviewFormState = { ok: false, errors: {} };

export function DecisionForm(props: Props) {
  const t = useTranslations("Admin.review");
  const enums = useTranslations("Enums");
  const errorText = useErrorText();
  const [state, dispatch, pending] = useActionState(decideAction, initial);
  const errors = state.errors;
  const formError = errors._form;
  const hasErrors = Object.keys(errors).length > 0;

  return (
    <form action={dispatch} onSubmit={(e) => submitWithoutReset(e, dispatch)} className="space-y-6" noValidate>
      <input type="hidden" name="id" value={props.id} />
      <input type="hidden" name="locale" value={props.locale} />

      {hasErrors ? (
        <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
          {formError ? errorText(formError) : t("decisionForm.fixErrors")}
        </p>
      ) : null}

      <Fieldset legend={t("decisionForm.checklist")}>
        <p className="text-sm text-muted-foreground">{t("decisionForm.checklistHint")}</p>
        <div className="grid gap-3 sm:grid-cols-2">
          {props.checklist.map((key) => (
            <div key={key}>
              <input type="hidden" name="checklistShown" value={key} />
              <CheckboxField name={`checklist.${key}`} label={t(`checklist.${key}`)} error={errors[`checklist.${key}`]} />
            </div>
          ))}
        </div>
      </Fieldset>

      {props.isDataset && props.canApprove ? (
        <Fieldset legend={t("decisionForm.level")}>
          <SelectField
            name="verificationLevel"
            label={t("decisionForm.level")}
            hint={t("decisionForm.levelHint")}
            error={errors.verificationLevel}
            placeholder={props.isUpdate ? t("decisionForm.levelKeep") : t("decisionForm.choose")}
            options={APPROVAL_LEVELS.map((l) => ({ value: l, label: enums(`VerificationLevel.${l}`) }))}
          />
        </Fieldset>
      ) : null}

      {props.canApprove && props.resolution.length > 0 ? (
        <Fieldset legend={t("decisionForm.resolve")}>
          <p className="text-sm text-muted-foreground">{t("decisionForm.resolveHint")}</p>
          {props.resolution.map((need) => (
            <SourceResolution key={need.index} need={need} options={props.sourceOptions} errors={errors} />
          ))}
        </Fieldset>
      ) : null}

      <Fieldset legend={t("sections.decision")}>
        <TextArea
          name="publicNote"
          label={t("decisionForm.publicNote")}
          hint={t("decisionForm.publicNoteHint")}
          error={errors.publicNote}
          maxLength={5000}
        />
        <TextArea
          name="internalNote"
          label={t("decisionForm.internalNote")}
          hint={t("decisionForm.internalNoteHint")}
          error={errors.internalNote}
          maxLength={5000}
        />
        {!props.canApprove ? <p className="text-sm text-muted-foreground">{t("decisionForm.approveEditorsOnly")}</p> : null}
        <div className="flex flex-wrap gap-3">
          {props.canApprove ? (
            <button type="submit" name="decision" value="APPROVE" disabled={pending} className={buttonVariants()}>
              {t("decisionForm.approve")}
            </button>
          ) : null}
          <button
            type="submit"
            name="decision"
            value="REQUEST_CHANGES"
            disabled={pending}
            className={buttonVariants({ variant: "outline" })}
          >
            {t("decisionForm.requestChanges")}
          </button>
          <button
            type="submit"
            name="decision"
            value="REJECT"
            disabled={pending}
            className={cn(buttonVariants({ variant: "outline" }), "text-destructive")}
          >
            {t("decisionForm.reject")}
          </button>
          <button type="submit" name="decision" value="COMMENT" disabled={pending} className={buttonVariants({ variant: "ghost" })}>
            {t("decisionForm.comment")}
          </button>
          {pending ? (
            <span role="status" className="self-center text-sm text-muted-foreground">
              {t("decisionForm.working")}
            </span>
          ) : null}
        </div>
      </Fieldset>
    </form>
  );
}

function SourceResolution({
  need,
  options,
  errors,
}: {
  need: ResolutionPrompt;
  options: Props["sourceOptions"];
  errors: Record<string, string>;
}) {
  const t = useTranslations("Admin.review.decisionForm");
  const enums = useTranslations("Enums");
  const [mode, setMode] = useState<"existing" | "new">(options.length ? "existing" : "new");
  const base = `sources.${need.index}`;
  const sourceError = errors[`${base}.source`] ?? errors[`${base}.sourceId`];

  return (
    <div className="space-y-3 rounded-md border p-4">
      <p className="text-sm font-medium">{t("reference", { n: need.index + 1, name: need.name ?? t("noName") })}</p>
      {need.publicationUrl ? (
        <p className="text-xs break-all text-muted-foreground">
          {need.publicationTitle
            ? t("publicationNamed", { title: need.publicationTitle, url: need.publicationUrl })
            : t("publicationLink", { url: need.publicationUrl })}
        </p>
      ) : null}
      {need.needsSource ? (
        <>
          <input type="hidden" name={`${base}.mode`} value={mode} />
          <div role="radiogroup" aria-label={t("mode")} className="flex flex-wrap gap-4 text-sm">
            {(["existing", "new"] as const).map((m) => (
              <label key={m} className="flex items-center gap-2">
                <input type="radio" name={`${base}.modeChoice`} value={m} checked={mode === m} onChange={() => setMode(m)} />
                {m === "existing" ? t("modeExisting") : t("modeNew")}
              </label>
            ))}
          </div>
          {mode === "existing" ? (
            <SelectField
              name={`${base}.sourceId`}
              label={t("chooseSource")}
              placeholder={t("choose")}
              error={sourceError}
              options={options.map((o) => ({ value: o.id, label: o.acronym ? `${o.name} (${o.acronym})` : o.name }))}
            />
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              <TextInput
                name={`${base}.newSource.name`}
                label={t("newName")}
                defaultValue={need.name ?? ""}
                error={errors[`${base}.newSource.name`] ?? sourceError}
                required
              />
              <TextInput name={`${base}.newSource.acronym`} label={t("newAcronym")} error={errors[`${base}.newSource.acronym`]} />
              <TextInput
                name={`${base}.newSource.website`}
                label={t("newWebsite")}
                type="url"
                defaultValue={need.url ?? originOf(need.publicationUrl)}
                error={errors[`${base}.newSource.website`]}
              />
              <SelectField
                name={`${base}.newSource.institutionType`}
                label={t("institutionType")}
                placeholder={t("choose")}
                error={errors[`${base}.newSource.institutionType`]}
                options={INSTITUTION_TYPES.map((v) => ({ value: v, label: enums(`InstitutionType.${v}`) }))}
                required
              />
            </div>
          )}
        </>
      ) : (
        <input type="hidden" name={`${base}.mode`} value="linked" />
      )}
      {need.needsPublicationType ? (
        <SelectField
          name={`${base}.publicationType`}
          label={t("publicationType")}
          placeholder={t("choose")}
          error={errors[`${base}.publicationType`]}
          options={PUBLICATION_TYPES.map((v) => ({ value: v, label: enums(`PublicationType.${v}`) }))}
          required
        />
      ) : null}
    </div>
  );
}

/** A contributor gives the page the data came from; its site is a good first guess at the institution's website. */
function originOf(url: string | null | undefined): string {
  if (!url) return "";
  try {
    return new URL(url).origin;
  } catch {
    return "";
  }
}
