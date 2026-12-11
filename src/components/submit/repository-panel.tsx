"use client";

import { useActionState } from "react";
import { useTranslations } from "next-intl";
import { codeText, hasCode } from "@/i18n/codes";
import { buttonVariants } from "@/components/ui/button";
import { TextInput } from "@/components/forms/fields";
import { submitWithoutReset } from "@/components/forms/use-action-submit";
import { StalledNotice } from "./stalled-notice";
import { usePoll } from "./use-poll";
import { setRepositoryUrlAction, type FormState } from "@/server/actions/contributions";

export type InspectionView = {
  status: "PENDING" | "SUCCEEDED" | "FAILED" | null;
  error: string | null;
  provider: string | null;
  warnings: string[];
  fileCount: number;
};

export function RepositoryPanel({
  id,
  url,
  inspection,
  providerLabel,
}: {
  id: string;
  url: string;
  inspection: InspectionView;
  providerLabel: string;
}) {
  const t = useTranslations("Submit.repository");
  const errorsT = useTranslations("Submit.errors");
  const warningsT = useTranslations("Submit.repository.warnings");
  const [state, dispatch, pending] = useActionState(setRepositoryUrlAction, { ok: true, errors: {} } as FormState);

  // While the worker inspects the repository, re-render the page from the server.
  // Stops once the status leaves PENDING, or after a while without a result.
  const poll = usePoll(inspection.status === "PENDING");

  const reason = (code: string | null) => codeText(errorsT, code, "generic");

  return (
    <section aria-labelledby="repository-heading" className="space-y-4 rounded-md border bg-card p-5">
      <h2 id="repository-heading" className="text-base font-semibold">
        {t("label")}
      </h2>
      <form action={dispatch} onSubmit={(e) => submitWithoutReset(e, dispatch)} className="flex flex-col gap-3 sm:flex-row sm:items-start">
        <input type="hidden" name="id" value={id} />
        <TextInput
          name="repositoryUrl"
          label={t("label")}
          hint={t("hint")}
          type="url"
          inputMode="url"
          required
          defaultValue={url}
          error={state.errors.repositoryUrl ?? state.errors._form}
          className="flex-1 [&>label]:sr-only"
        />
        <button type="submit" disabled={pending} className={`${buttonVariants({ size: "lg" })} mt-1 h-10`}>
          {inspection.status === "FAILED" ? t("retry") : t("retrieve")}
        </button>
      </form>

      <div aria-live="polite">
        {inspection.status === "PENDING" && !poll.stalled ? (
          <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
            <span className="size-2 animate-pulse rounded-full bg-primary" aria-hidden="true" />
            {t("pending", { provider: providerLabel })}
          </p>
        ) : null}
        {poll.stalled ? <StalledNotice onRetry={poll.retry} /> : null}
        {inspection.status === "SUCCEEDED" ? (
          <div className="space-y-2 text-sm">
            <p role="status" className="rounded-md bg-primary/10 p-3 text-primary">
              {t("succeeded", { provider: providerLabel })}
            </p>
            {inspection.fileCount > 0 ? <p className="text-muted-foreground">{t("filesFound", { count: inspection.fileCount })}</p> : null}
            {inspection.warnings.length > 0 ? (
              <ul className="list-disc space-y-1 pl-5 text-warning">
                {inspection.warnings.map((w) => (
                  <li key={w}>{hasCode(warningsT, w) ? codeText(warningsT, w, w) : w}</li>
                ))}
              </ul>
            ) : null}
          </div>
        ) : null}
        {inspection.status === "FAILED" ? (
          <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
            {t("failed", { reason: reason(inspection.error) })}
          </p>
        ) : null}
      </div>
    </section>
  );
}
