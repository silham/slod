"use client";

import { startTransition, useActionState, useEffect, useRef, useState } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { codeText } from "@/i18n/codes";
import { Turnstile } from "@/components/security/turnstile";
import { TURNSTILE_FIELD } from "@/lib/turnstile";
import { submitWithoutReset } from "@/components/forms/use-action-submit";
import { buttonVariants } from "@/components/ui/button";
import { FormMessage } from "@/components/auth/auth-form-parts";
import { editorAction, type FormState } from "@/server/actions/contributions";
import { errorsByField, type EditorValues } from "@/server/modules/contributions/editor-values";
import type { DatasetOptions } from "./dataset-fields";
import { SuggestionFields } from "./suggestion-fields";

const initial: FormState = { ok: true, errors: {} };
const AUTOSAVE_MS = 4000;

/** The government-source suggestion form. Dataset submissions use the step-by-step `SubmissionWizard`. */
export function SubmissionEditor({
  id,
  locale,
  values,
  options,
  initialErrors,
  turnstileSiteKey,
}: {
  id: string;
  locale: string;
  values: EditorValues;
  options: Pick<DatasetOptions, "sources">;
  initialErrors?: Record<string, string>;
  turnstileSiteKey: string | null;
}) {
  const t = useTranslations("Submit");
  const errorsT = useTranslations("Submit.errors");
  const format = useFormatter();
  const [state, dispatch, pending] = useActionState(editorAction, { ...initial, errors: initialErrors ?? {} });
  const formRef = useRef<HTMLFormElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [token, setToken] = useState("");
  const [lastIntent, setLastIntent] = useState<"save" | "submit">("save");
  // Submit was pressed before the security check had finished.
  const [unverified, setUnverified] = useState(false);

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
      setLastIntent("save");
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
        const submitting = (e.nativeEvent as SubmitEvent).submitter?.getAttribute("value") === "submit";
        // Sending now would only be refused, and would restart a check in progress.
        const waiting = submitting && Boolean(turnstileSiteKey) && !token;
        setUnverified(waiting);
        if (waiting) return e.preventDefault();
        cancelAutosave();
        setLastIntent(submitting ? "submit" : "save");
        submitWithoutReset(e, dispatch);
      }}
      noValidate
      className="space-y-6"
    >
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="locale" value={locale} />

      <SuggestionFields values={values} errors={errors} sources={options.sources} />

      <input type="hidden" name={TURNSTILE_FIELD} value={token} />
      {turnstileSiteKey ? (
        <Turnstile siteKey={turnstileSiteKey} onToken={setToken} resetSignal={lastIntent === "submit" && !state.ok ? state : null} />
      ) : null}

      <div className="sticky bottom-0 z-10 -mx-4 space-y-3 border-t bg-card px-4 py-4 sm:mx-0 sm:rounded-md sm:border">
        <div aria-live="polite" className="space-y-2">
          {unverified && !token ? <FormMessage kind="error">{errorsT("captchaFailed")}</FormMessage> : null}
          {formError ? <FormMessage kind="error">{codeText(errorsT, formError, "generic")}</FormMessage> : null}
          {!formError && hasFieldErrors ? <FormMessage kind="error">{t("fixErrors")}</FormMessage> : null}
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
