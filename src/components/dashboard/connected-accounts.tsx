"use client";

import { useState, useTransition } from "react";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { FormMessage } from "@/components/auth/auth-form-parts";
import { buttonVariants } from "@/components/ui/button";
import { authClient } from "@/lib/auth-client";
import { oauthErrorKey } from "@/lib/oauth-errors";
import { disconnectGithubAction } from "@/server/actions/accounts";

export function ConnectedAccounts({
  account,
  canConnect,
  returnTo,
}: {
  account: { username: string | null } | null;
  canConnect: boolean;
  returnTo: string;
}) {
  const t = useTranslations("Dashboard.accounts");
  const errorsT = useTranslations("Auth.oauthErrors");
  const errorKey = oauthErrorKey(useSearchParams().get("error"));
  const [failed, setFailed] = useState(false);
  const [pending, startTransition] = useTransition();

  async function connect() {
    setFailed(false);
    // Leaves the page for GitHub; failures come back as `?error=` on this one.
    const { error } = await authClient.linkSocial({ provider: "github", callbackURL: returnTo, errorCallbackURL: returnTo });
    if (error) setFailed(true);
  }

  function disconnect() {
    setFailed(false);
    startTransition(async () => {
      const result = await disconnectGithubAction();
      if (!result.ok) setFailed(true);
    });
  }

  return (
    <section aria-labelledby="connected-accounts" className="mt-10 max-w-2xl border-t pt-6">
      <h2 id="connected-accounts" className="heading-serif text-xl">
        {t("title")}
      </h2>
      <p className="mt-2 text-sm text-muted-foreground">{t("intro")}</p>
      {failed ? (
        <div className="mt-4">
          <FormMessage kind="error">{errorsT("generic")}</FormMessage>
        </div>
      ) : errorKey && !account ? (
        <div className="mt-4">
          <FormMessage kind="error">{errorsT(errorKey)}</FormMessage>
        </div>
      ) : null}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-md border p-4">
        <div>
          <p className="font-medium">GitHub</p>
          <p className="text-sm text-muted-foreground">
            {account ? (account.username ? t("connectedAs", { username: account.username }) : t("connected")) : t("notConnected")}
          </p>
        </div>
        {account ? (
          <button type="button" onClick={disconnect} disabled={pending} className={buttonVariants({ variant: "outline" })}>
            {t("disconnect")}
          </button>
        ) : canConnect ? (
          <button type="button" onClick={connect} className={buttonVariants({ variant: "outline" })}>
            {t("connect")}
          </button>
        ) : null}
      </div>
      {account ? <p className="mt-2 text-xs text-muted-foreground">{t("disconnectNote")}</p> : null}
    </section>
  );
}
