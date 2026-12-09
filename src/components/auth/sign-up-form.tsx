"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { authClient } from "@/lib/auth-client";
import { buttonVariants } from "@/components/ui/button";
import { Field, FormMessage, SocialButtons, type Providers } from "./auth-form-parts";

export function SignUpForm({ providers, callbackURL }: { providers: Providers; callbackURL: string }) {
  const t = useTranslations("Auth");
  const [pending, setPending] = useState(false);
  const [status, setStatus] = useState<{ kind: "error" | "success"; message: string } | null>(null);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setPending(true);
    setStatus(null);
    const { error } = await authClient.signUp.email({
      name: String(form.get("name")),
      email: String(form.get("email")),
      password: String(form.get("password")),
      callbackURL,
    });
    setPending(false);
    // An existing address gets the same response, so sign-up cannot be used to probe accounts.
    if (error && error.code !== "USER_ALREADY_EXISTS" && error.code !== "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL") {
      setStatus({ kind: "error", message: t("errorGeneric") });
      return;
    }
    event.currentTarget?.reset?.();
    setStatus({ kind: "success", message: t("verificationSent") });
  }

  if (status?.kind === "success") return <FormMessage kind="success">{status.message}</FormMessage>;

  return (
    <div className="space-y-6">
      {status ? <FormMessage kind={status.kind}>{status.message}</FormMessage> : null}
      <SocialButtons providers={providers} callbackURL={callbackURL} />
      <form onSubmit={onSubmit} className="space-y-4" aria-busy={pending}>
        <Field id="name" label={t("name")} autoComplete="name" required maxLength={100} />
        <Field id="email" type="email" label={t("email")} autoComplete="email" required />
        <Field
          id="password"
          type="password"
          label={t("password")}
          hint={t("passwordHint")}
          autoComplete="new-password"
          required
          minLength={10}
          maxLength={128}
        />
        <button type="submit" disabled={pending} className={`${buttonVariants({ size: "lg" })} w-full`}>
          {pending ? t("submitting") : t("signUp")}
        </button>
      </form>
    </div>
  );
}
