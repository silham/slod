"use client";

import { startTransition, useActionState, useCallback, useEffect, useId, useRef, useState } from "react";
import { AlertCircle, Check } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { codeText } from "@/i18n/codes";
import { cn } from "@/lib/utils";
import { Turnstile } from "@/components/security/turnstile";
import { TURNSTILE_FIELD } from "@/lib/turnstile";
import { submitWithoutReset } from "@/components/forms/use-action-submit";
import { FormIdContext } from "@/components/forms/fields";
import { buttonVariants } from "@/components/ui/button";
import { FormMessage } from "@/components/auth/auth-form-parts";
import { editorAction, type FormState } from "@/server/actions/contributions";
import { errorsByField, type EditorValues, type LinkRow, type SourceRow } from "@/server/modules/contributions/editor-values";
import { knownLicense } from "@/server/modules/contributions/licenses";
import {
  CoverageStep,
  DescriptionStep,
  LicenceStep,
  LinksFields,
  SourcesStep,
  type DatasetOptions,
  type Retrieved,
} from "./dataset-fields";
import { isStep, missingItems, stepComplete, stepsWithErrors, STEPS, type Missing, type Step } from "./steps";

const initial: FormState = { ok: true, errors: {} };
const AUTOSAVE_MS = 4000;

export type WizardProps = {
  id: string;
  locale: string;
  type: "EXTERNAL_REPOSITORY" | "DIRECT_UPLOAD";
  values: EditorValues;
  sources: SourceRow[];
  links: LinkRow[];
  options: DatasetOptions;
  licenseSuggestion: { id: string; name: string; hint: string } | null;
  retrieved: Retrieved;
  /** Whether the data step has what a submission needs (a repository link or an accepted file). */
  dataComplete: boolean;
  /** What the data step holds, for the review summary. */
  dataSummary: string;
  dataPanel: React.ReactNode;
  imagePanel: React.ReactNode;
  turnstileSiteKey: string | null;
};

/** The form's current values, one string per field ("" when empty), for progress and the review step. */
function snapshot(form: HTMLFormElement | null): Record<string, string> {
  const out: Record<string, string> = {};
  if (!form) return out;
  for (const [k, v] of new FormData(form)) if (typeof v === "string") out[k] = v;
  return out;
}

export function SubmissionWizard(props: WizardProps) {
  const t = useTranslations("Submit");
  const w = useTranslations("Submit.wizard");
  const errorsT = useTranslations("Submit.errors");
  const format = useFormatter();
  const formId = `submission-${useId().replace(/:/g, "")}`;
  const headingRef = useRef<HTMLHeadingElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Read by the effect that reacts to a result; `intent` is the same for rendering.
  const intentRef = useRef<"save" | "submit">("save");
  const [intent, setIntentState] = useState<"save" | "submit">("save");
  const setIntent = (i: "save" | "submit") => {
    intentRef.current = i;
    setIntentState(i);
  };

  const [state, dispatch, pending] = useActionState(editorAction, initial);
  const [step, setStep] = useState<Step>("data");
  const [values, setValues] = useState<Record<string, string>>({});
  const [token, setToken] = useState("");
  // Submit was pressed before the security check had finished.
  const [unverified, setUnverified] = useState(false);

  const errors = errorsByField(state.errors);
  const errorSteps = stepsWithErrors(errors);
  const dataLabel = w(`dataMissing.${props.type}`);
  const missing = missingItems(values, { dataComplete: props.dataComplete, dataLabel });
  const index = STEPS.indexOf(step);

  // The step lives in the URL hash, so a refresh or the browser's Back button keeps the place.
  useEffect(() => {
    const fromHash = () => {
      const h = window.location.hash.slice(1);
      setStep(isStep(h) ? h : "data");
    };
    fromHash();
    setValues(snapshot(formRef.current));
    window.addEventListener("popstate", fromHash);
    window.addEventListener("hashchange", fromHash);
    return () => {
      window.removeEventListener("popstate", fromHash);
      window.removeEventListener("hashchange", fromHash);
    };
  }, []);

  const goTo = useCallback((next: Step, { focus = true } = {}) => {
    setStep(next);
    setValues(snapshot(formRef.current));
    if (window.location.hash.slice(1) !== next) window.history.pushState(null, "", `#${next}`);
    if (focus) {
      headingRef.current?.focus({ preventScroll: true });
      headingRef.current?.scrollIntoView({ block: "start", behavior: "smooth" });
    }
  }, []);

  // After a failed submit, show the first step that needs attention.
  const firstErrorStep = errorSteps[0];
  useEffect(() => {
    if (intentRef.current === "submit" && !state.ok && firstErrorStep) goTo(firstErrorStep);
  }, [state, firstErrorStep, goTo]);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  function save() {
    if (timer.current) clearTimeout(timer.current);
    const form = formRef.current;
    if (!form) return;
    const data = new FormData(form);
    data.set("intent", "save");
    setIntent("save");
    startTransition(() => dispatch(data));
  }

  /** Edits anywhere in the steps, except in the separate repository, file and image forms. */
  function onInput(e: React.FormEvent<HTMLDivElement>) {
    // Compare the elements: `form.id` is shadowed by the hidden input named "id".
    const owner = (e.target as HTMLInputElement).form;
    if (owner && owner !== formRef.current) return;
    setValues(snapshot(formRef.current));
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(save, AUTOSAVE_MS);
  }

  function next() {
    save();
    goTo(STEPS[Math.min(index + 1, STEPS.length - 1)]!);
  }

  const formError = errors._form;
  const outside = (["repositoryUrl", "files"] as const).filter((k) => errors[k]);

  return (
    <div onInput={onInput} className="space-y-6">
      <Stepper step={step} missing={missing} errorSteps={errorSteps} onSelect={(s) => goTo(s)} />

      <div className="rounded-md border bg-card">
        <div className="border-b px-5 py-4 sm:px-6">
          <p className="meta hidden sm:block">{w("stepOf", { n: index + 1, total: STEPS.length })}</p>
          <h2 ref={headingRef} tabIndex={-1} className="heading-serif mt-1 scroll-mt-24 text-xl outline-none">
            {w(`steps.${step}`)}
            {step === "coverage" ? (
              <span className="ml-2 align-middle text-xs font-normal text-muted-foreground">({w("optional")})</span>
            ) : null}
          </h2>
          <p className="mt-1 max-w-prose text-sm text-muted-foreground">
            {step === "data" ? w(`intro.data.${props.type}`) : w(`intro.${step}`)}
          </p>
        </div>

        <div className="space-y-8 p-5 sm:p-6">
          {/* Every step stays mounted, so what was typed on one is still saved from another. */}
          <div hidden={step !== "data"} className="space-y-8">
            {props.dataPanel}
            {outside.map((key) => (
              <FormMessage key={key} kind="error">
                {codeText(errorsT, errors[key], "generic")}
              </FormMessage>
            ))}
            <FormIdContext value={formId}>
              <LinksFields rows={props.links} errors={errors} />
            </FormIdContext>
          </div>
          <FormIdContext value={formId}>
            <div hidden={step !== "description"}>
              <DescriptionStep
                values={props.values}
                errors={errors}
                options={props.options}
                retrieved={props.retrieved}
                image={<FormIdContext value={undefined}>{props.imagePanel}</FormIdContext>}
              />
            </div>
            <div hidden={step !== "licence"}>
              <LicenceStep values={props.values} errors={errors} licenseSuggestion={props.licenseSuggestion} />
            </div>
            <div hidden={step !== "sources"}>
              <SourcesStep
                rows={props.sources}
                notApplicable={props.values.originalSourceNotApplicable === true}
                errors={errors}
                sources={props.options.sources}
              />
            </div>
            <div hidden={step !== "coverage"}>
              <CoverageStep values={props.values} errors={errors} />
            </div>
          </FormIdContext>
          {step === "review" ? (
            <Review values={values} missing={missing} options={props.options} dataSummary={props.dataSummary} onEdit={(s) => goTo(s)} />
          ) : null}
          {/* Mounted with the review step, so the token is fresh when it is used. */}
          {step === "review" && props.turnstileSiteKey ? (
            <Turnstile siteKey={props.turnstileSiteKey} onToken={setToken} resetSignal={intent === "submit" && !state.ok ? state : null} />
          ) : null}
        </div>
      </div>

      <form
        ref={formRef}
        id={formId}
        action={dispatch}
        onSubmit={(e) => {
          const submitter = (e.nativeEvent as SubmitEvent).submitter;
          const submitting = submitter?.getAttribute("value") === "submit";
          // Sending now would only be refused, and would restart a check in progress.
          const waiting = submitting && Boolean(props.turnstileSiteKey) && !token;
          setUnverified(waiting);
          if (waiting) return e.preventDefault();
          if (timer.current) clearTimeout(timer.current);
          setIntent(submitting ? "submit" : "save");
          submitWithoutReset(e, dispatch);
        }}
        noValidate
        className="sticky bottom-0 z-10 -mx-4 border-t bg-card px-4 py-3 sm:mx-0 sm:rounded-md sm:border"
      >
        <input type="hidden" name="id" value={props.id} />
        <input type="hidden" name="locale" value={props.locale} />
        <input type="hidden" name={TURNSTILE_FIELD} value={token} />
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div aria-live="polite" className="min-h-5 text-sm">
            {unverified && !token ? (
              <span className="font-medium text-destructive">{errorsT("captchaFailed")}</span>
            ) : formError ? (
              <span className="font-medium text-destructive">{codeText(errorsT, formError, "generic")}</span>
            ) : errorSteps.length && intent === "submit" ? (
              <span className="font-medium text-destructive">{t("fixErrors")}</span>
            ) : pending ? (
              <span className="text-muted-foreground">{t("saving")}</span>
            ) : state.ok && state.savedAt ? (
              <span className="text-muted-foreground">
                {t("draftSaved")} {format.dateTime(new Date(state.savedAt), { timeStyle: "short" })}
              </span>
            ) : null}
          </div>
          <div className="flex flex-wrap gap-2">
            {index > 0 ? (
              <button type="button" onClick={() => goTo(STEPS[index - 1]!)} className={buttonVariants({ variant: "ghost", size: "lg" })}>
                {w("back")}
              </button>
            ) : null}
            <button
              type="submit"
              name="intent"
              value="save"
              disabled={pending}
              className={buttonVariants({ variant: "outline", size: "lg" })}
            >
              {t("saveDraft")}
            </button>
            {step === "review" ? (
              <button type="submit" name="intent" value="submit" disabled={pending} className={buttonVariants({ size: "lg" })}>
                {pending && intent === "submit" ? t("submitting") : t("submitForReview")}
              </button>
            ) : (
              <button type="button" onClick={next} className={buttonVariants({ size: "lg" })}>
                {w("continue")}
              </button>
            )}
          </div>
        </div>
      </form>
    </div>
  );
}

// ── Stepper ──────────────────────────────────────────────────────────────────

function Stepper({
  step,
  missing,
  errorSteps,
  onSelect,
}: {
  step: Step;
  missing: Missing[];
  errorSteps: Step[];
  onSelect: (s: Step) => void;
}) {
  const w = useTranslations("Submit.wizard");
  const index = STEPS.indexOf(step);
  return (
    <nav aria-label={w("progress")}>
      {/* Small screens: one line and a bar. */}
      <div className="sm:hidden">
        <p className="text-sm">
          <span className="meta">{w("stepOf", { n: index + 1, total: STEPS.length })}</span> · {w(`steps.${step}`)}
        </p>
        <div className="mt-2 h-1 rounded-sm bg-muted" aria-hidden="true">
          <div className="h-1 rounded-sm bg-primary" style={{ width: `${((index + 1) / STEPS.length) * 100}%` }} />
        </div>
      </div>
      <ol className="hidden gap-1 sm:grid sm:grid-cols-6">
        {STEPS.map((s, i) => {
          const hasErrors = errorSteps.includes(s);
          const done = !hasErrors && i < STEPS.length - 1 && stepComplete(s, missing) && s !== "coverage";
          const current = s === step;
          const status = hasErrors ? w("status.errors") : done ? w("status.complete") : "";
          return (
            <li key={s}>
              <button
                type="button"
                onClick={() => onSelect(s)}
                aria-current={current ? "step" : undefined}
                className={cn(
                  "flex w-full flex-col items-start gap-1 border-t-2 px-1 pt-2 pb-1 text-left text-sm transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                  current
                    ? "border-primary text-foreground"
                    : "border-border text-muted-foreground hover:border-primary/50 hover:text-foreground",
                  hasErrors && "border-destructive",
                )}
              >
                <span className="flex items-center gap-1.5 font-mono text-xs">
                  {hasErrors ? (
                    <AlertCircle className="size-3.5 text-destructive" aria-hidden="true" />
                  ) : done ? (
                    <Check className="size-3.5 text-primary" aria-hidden="true" />
                  ) : (
                    <span aria-hidden="true">{String(i + 1).padStart(2, "0")}</span>
                  )}
                </span>
                <span className={cn(current && "font-medium")}>
                  {w(`steps.${s}`)}
                  {status ? <span className="sr-only">, {status}</span> : null}
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

// ── Review ───────────────────────────────────────────────────────────────────

function Review({
  values,
  missing,
  options,
  dataSummary,
  onEdit,
}: {
  values: Record<string, string>;
  missing: Missing[];
  options: DatasetOptions;
  dataSummary: string;
  onEdit: (s: Step) => void;
}) {
  const w = useTranslations("Submit.wizard");
  const f = useTranslations("Submit.fields");
  const enums = useTranslations("Enums");
  const has = (k: string) => Boolean(values[k]?.trim());
  const v = (k: string) => values[k]?.trim() ?? "";

  const category = options.categories.find((c) => c.id === v("categoryId"));
  const subcategory = category?.children.find((c) => c.id === v("subcategoryId"));
  const licence = v("licenseId");
  const licenceText =
    licence === "custom"
      ? v("licenseName") || f("licenseCustom")
      : licence === "unknown"
        ? f("licenseUnknown")
        : (knownLicense(licence)?.name ?? "");
  const rowsOf = (prefix: string, key: string) =>
    Object.keys(values)
      .filter((k) => new RegExp(`^${prefix}\\.\\d+\\.${key}$`).test(k) && has(k))
      .map((k) => v(k));
  const sources = Object.keys(values)
    .filter((k) => /^sources\.\d+\.name$/.test(k))
    .map((k) => {
      const i = k.split(".")[1];
      return [v(k), v(`sources.${i}.publicationUrl`)].filter(Boolean).join(" — ");
    })
    .filter(Boolean);
  const links = rowsOf("links", "url");
  const languageLabel = has("language") ? enums(`Language.${v("language")}` as never) : "";

  const sections: { step: Step; rows: [string, string][] }[] = [
    {
      step: "data",
      rows: [
        [w("review.data"), dataSummary],
        [w("links.heading"), links.join("\n")],
      ],
    },
    {
      step: "description",
      rows: [
        [f("title"), v("title")],
        [f("summary"), v("summary")],
        [f("category"), [category?.name, subcategory?.name].filter(Boolean).join(" › ")],
        [f("keywords"), v("keywords")],
        [f("language"), languageLabel],
      ],
    },
    { step: "licence", rows: [[f("licenseId"), licenceText]] },
    {
      step: "sources",
      rows: [[w("steps.sources"), values.originalSourceNotApplicable === "on" ? f("originalSourceNotApplicable") : sources.join("\n")]],
    },
    {
      step: "coverage",
      rows: [
        [w("review.period"), [v("temporalStart"), v("temporalEnd")].filter(Boolean).join(" – ")],
        [f("geographicCoverage"), v("geographicCoverage")],
        [f("extractionMethod"), v("extractionMethod")],
      ],
    },
  ];

  return (
    <div className="space-y-6">
      {missing.length ? (
        <div role="note" className="rounded-md border border-warning/40 bg-warning-surface p-4 text-sm">
          <p className="font-medium text-warning">{w("review.missing")}</p>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            {missing.map((m) => (
              <li key={m.field}>
                <button type="button" onClick={() => onEdit(m.step)} className="text-left text-primary underline-offset-4 hover:underline">
                  {m.field === "data" ? m.label : m.label === "sourcesRequired" ? w("review.sourcesRequired") : f(m.label as never)}
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <p role="note" className="rounded-md bg-primary/10 p-4 text-sm text-primary">
          {w("review.ready")}
        </p>
      )}

      <div className="divide-y rounded-md border">
        {sections.map((s) => (
          <section key={s.step} aria-labelledby={`review-${s.step}`} className="p-4">
            <div className="flex items-baseline justify-between gap-3">
              <h3 id={`review-${s.step}`} className="text-sm font-semibold">
                {w(`steps.${s.step}`)}
              </h3>
              <button type="button" onClick={() => onEdit(s.step)} className={buttonVariants({ variant: "link", size: "sm" })}>
                {w("edit")}
                <span className="sr-only"> {w(`steps.${s.step}`)}</span>
              </button>
            </div>
            <dl className="mt-2 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[12rem_1fr]">
              {s.rows.map(([label, value]) => (
                <div key={label} className="contents">
                  <dt className="text-muted-foreground">{label}</dt>
                  <dd className={cn("break-words whitespace-pre-line", !value && "text-muted-foreground")}>
                    {value ? (value.length > 280 ? `${value.slice(0, 280)}…` : value) : w("review.notProvided")}
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
    </div>
  );
}
