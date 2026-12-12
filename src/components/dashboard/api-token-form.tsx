"use client";

import { useActionState, useState } from "react";
import { useTranslations } from "next-intl";
import { buttonVariants } from "@/components/ui/button";
import { FormMessage } from "@/components/auth/auth-form-parts";
import { SelectField, TextInput } from "@/components/forms/fields";
import { submitWithoutReset } from "@/components/forms/use-action-submit";
import { codeText } from "@/i18n/codes";
import { cn } from "@/lib/utils";
import { createApiTokenAction, type TokenFormState } from "@/server/actions/api-tokens";

const EXPIRY_CHOICES = ["90", "30", "365", "never"] as const;

export function ApiTokenForm({ activeCount, maxActive }: { activeCount: number; maxActive: number }) {
  const t = useTranslations("Dashboard.tokens");
  const errorsT = useTranslations("Submit.errors");
  const [state, dispatch, pending] = useActionState(createApiTokenAction, { ok: true, errors: {} } as TokenFormState);
  const e = state.errors;
  const full = activeCount >= maxActive;

  return (
    <div className="space-y-4">
      {state.created ? <NewToken key={state.created.id} name={state.created.name} token={state.created.token} /> : null}
      {full ? (
        <p className="text-sm text-muted-foreground">{t("limitReached", { max: maxActive })}</p>
      ) : (
        // A new key after each created token clears the fields; a failed attempt keeps what was typed.
        <form
          key={state.created?.id ?? "new"}
          action={dispatch}
          onSubmit={(event) => submitWithoutReset(event, dispatch)}
          noValidate
          className="grid max-w-2xl gap-4 sm:grid-cols-[1fr_12rem_auto] sm:items-start"
        >
          <TextInput name="name" label={t("name")} hint={t("nameHint")} error={e.name} required maxLength={100} />
          <SelectField
            name="expiresIn"
            label={t("expiry")}
            defaultValue="90"
            error={e.expiresIn}
            options={EXPIRY_CHOICES.map((value) => ({ value, label: t(`expiryChoice.${value}`) }))}
          />
          <button type="submit" disabled={pending} className={cn(buttonVariants({ size: "lg" }), "sm:mt-[1.625rem]")}>
            {t("create")}
          </button>
          <div aria-live="polite" className="sm:col-span-3">
            {e._form ? <FormMessage kind="error">{codeText(errorsT, e._form, "generic")}</FormMessage> : null}
          </div>
        </form>
      )}
    </div>
  );
}

function NewToken({ name, token }: { name: string; token: string }) {
  const t = useTranslations("Dashboard.tokens");
  const [copied, setCopied] = useState<"idle" | "copied" | "failed">("idle");

  async function copy() {
    try {
      await navigator.clipboard.writeText(token);
      setCopied("copied");
    } catch {
      setCopied("failed");
    }
  }

  return (
    <section aria-labelledby="new-token-title" className="max-w-2xl space-y-3 rounded-md border border-primary/40 bg-primary/5 p-4">
      <h2 id="new-token-title" className="font-medium">
        {t("createdTitle", { name })}
      </h2>
      <p className="text-sm text-muted-foreground">{t("createdWarning")}</p>
      <div className="flex flex-wrap items-center gap-2">
        {/* Readonly input rather than text: one triple-click selects the whole token. */}
        <input
          readOnly
          value={token}
          aria-label={t("tokenLabel")}
          onFocus={(event) => event.currentTarget.select()}
          className="h-10 min-w-0 flex-1 rounded-md border bg-card px-3 font-mono text-sm"
        />
        <button type="button" onClick={copy} className={buttonVariants({ variant: "outline", size: "lg" })}>
          {copied === "copied" ? t("copied") : t("copy")}
        </button>
      </div>
      <p role="status" className="min-h-5 text-sm text-muted-foreground">
        {copied === "failed" ? t("copyFailed") : null}
      </p>
    </section>
  );
}
