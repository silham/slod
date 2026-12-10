"use client";

import { startTransition, useActionState, useEffect, useRef } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { codeText } from "@/i18n/codes";
import { submitWithoutReset } from "@/components/forms/use-action-submit";
import { buttonVariants } from "@/components/ui/button";
import { FormMessage } from "@/components/auth/auth-form-parts";
import { editorAction, type FormState } from "@/server/actions/contributions";
import { errorsByField, type EditorValues } from "@/server/modules/contributions/editor-values";
import { DatasetFields, type DatasetOptions } from "./dataset-fields";
import { SuggestionFields } from "./suggestion-fields";

const initial: FormState = { ok: true, errors: {} };
const AUTOSAVE_MS = 4000;
const OUTSIDE_FIELDS = ["repositoryUrl", "files"] as const;

export function SubmissionEditor({
  id,
  locale,
  type,
  values,
  options,
  licenseSuggestion,
  initialErrors,
}: {
  id: string;
  locale: string;
  type: "EXTERNAL_REPOSITORY" | "DIRECT_UPLOAD" | "GOVERNMENT_SOURCE";
  values: EditorValues;
  options: DatasetOptions;
  licenseSuggestion: { id: string; name: string; hint: string } | null;
  initialErrors?: Record<string, string>;
}) {
  const t = useTranslations("Submit");
  const errorsT = useTranslations("Submit.errors");
  const format = useFormatter();
  const [state, dispatch, pending] = useActionState(editorAction, { ...initial, errors: initialErrors ?? {} });
  const formRef = useRef<HTMLFormElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  function scheduleAutosave() {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      const form = formRef.current;
      if (!form) return;
      const data = new FormData(form);
      data.set("intent", "save");
      startTransition(() => dispatch(data));
    }, AUTOSAVE_MS);
  }

  function cancelAutosave() {
    if (timer.current) clearTimeout(timer.current);
  }

  const errors = errorsByField(state.errors);
  const formError = errors._form;
  const hasFieldErrors = Object.keys(errors).some((k) => k !== "_form");

  return (
    <form
      ref={formRef}
      action={dispatch}
      onInput={scheduleAutosave}
      onSubmit={(e) => {
        cancelAutosave();
        submitWithoutReset(e, dispatch);
      }}
      noValidate
      className="space-y-6"
    >
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="locale" value={locale} />

      {type === "GOVERNMENT_SOURCE" ? (
        <SuggestionFields values={values} errors={errors} sources={options.sources} />
      ) : (
        <DatasetFields values={values} errors={errors} options={options} licenseSuggestion={licenseSuggestion} />
      )}

      <div className="sticky bottom-0 z-10 -mx-4 space-y-3 border-t bg-background/95 px-4 py-4 backdrop-blur sm:mx-0 sm:rounded-xl sm:border">
        <div aria-live="polite" className="space-y-2">
          {formError ? <FormMessage kind="error">{codeText(errorsT, formError, "generic")}</FormMessage> : null}
          {!formError && hasFieldErrors ? <FormMessage kind="error">{t("fixErrors")}</FormMessage> : null}
          {/* These belong to the repository and files panels, which are separate forms. */}
          {OUTSIDE_FIELDS.filter((key) => errors[key]).map((key) => (
            <FormMessage key={key} kind="error">
              {codeText(errorsT, errors[key], "generic")}
            </FormMessage>
          ))}
          {state.ok && state.savedAt ? (
            <p className="text-sm text-muted-foreground">
              {t("draftSaved")} {format.dateTime(new Date(state.savedAt), { timeStyle: "short" })}
            </p>
          ) : null}
        </div>
        <div className="flex flex-wrap gap-3">
          <button
            type="submit"
            name="intent"
            value="save"
            disabled={pending}
            className={buttonVariants({ variant: "outline", size: "lg" })}
          >
            {pending ? t("saving") : t("saveDraft")}
          </button>
          <button type="submit" name="intent" value="submit" disabled={pending} className={buttonVariants({ size: "lg" })}>
            {pending ? t("submitting") : t("submitForReview")}
          </button>
        </div>
      </div>
    </form>
  );
}
