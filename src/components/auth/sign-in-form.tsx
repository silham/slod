"use client";

import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { authClient } from "@/lib/auth-client";
import { oauthErrorKey } from "@/lib/oauth-errors";
import { safeReturnTo } from "@/lib/safe-redirect";
import { buttonVariants } from "@/components/ui/button";
import { Field, FormMessage, SocialButtons, type Providers } from "./auth-form-parts";

type Status = { kind: "error" | "success"; message: string } | null;

export function SignInForm({ providers }: { providers: Providers }) {
  const t = useTranslations("Auth");
  const errorsT = useTranslations("Auth.oauthErrors");
  const params = useSearchParams();
  const next = safeReturnTo(params.get("next"));
  const oauthError = oauthErrorKey(params.get("error"));
  const [pending, setPending] = useState<"password" | "magic" | null>(null);
  const [status, setStatus] = useState<Status>(oauthError ? { kind: "error", message: errorsT(oauthError) } : null);

  async function onPassword(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setPending("password");
    setStatus(null);
    const { error } = await authClient.signIn.email({
      email: String(form.get("email")),
      password: String(form.get("password")),
      callbackURL: next,
    });
    setPending(null);
    if (!error) {
      // Full navigation so server components pick up the new session cookie.
      window.location.assign(next);
      return;
    }
    const message =
      error.code === "EMAIL_NOT_VERIFIED"
        ? t("errorEmailNotVerified")
        : error.code === "INVALID_EMAIL_OR_PASSWORD"
          ? t("errorInvalidCredentials")
          : t("errorGeneric");
    setStatus({ kind: "error", message });
  }

  async function onMagicLink(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setPending("magic");
    setStatus(null);
    const { error } = await authClient.signIn.magicLink({ email: String(form.get("magic-email")), callbackURL: next });
    setPending(null);
    // Same message whether or not the address exists (no account enumeration).
    setStatus(
      error && error.status !== 400 ? { kind: "error", message: t("errorGeneric") } : { kind: "success", message: t("magicLinkSent") },
    );
  }

  return (
    <div className="space-y-6">
      {status ? <FormMessage kind={status.kind}>{status.message}</FormMessage> : null}
      <SocialButtons providers={providers} callbackURL={next} />
      <form onSubmit={onPassword} className="space-y-4" aria-busy={pending === "password"}>
        <Field id="email" type="email" label={t("email")} autoComplete="email" required />
        <Field id="password" type="password" label={t("password")} autoComplete="current-password" required minLength={10} />
        <button type="submit" disabled={pending !== null} className={`${buttonVariants({ size: "lg" })} w-full`}>
          {pending === "password" ? t("submitting") : t("signIn")}
        </button>
      </form>
      <form onSubmit={onMagicLink} className="space-y-3 border-t pt-6" aria-busy={pending === "magic"}>
        <Field id="magic-email" type="email" label={t("orMagicLink")} autoComplete="email" required hint={t("forgotPassword")} />
        <button type="submit" disabled={pending !== null} className={`${buttonVariants({ variant: "outline", size: "lg" })} w-full`}>
          {pending === "magic" ? t("submitting") : t("sendMagicLink")}
        </button>
      </form>
    </div>
  );
}
