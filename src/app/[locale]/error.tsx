"use client";

import { useEffect } from "react";
import { useTranslations } from "next-intl";
import { buttonVariants } from "@/components/ui/button";

export default function ErrorBoundary({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  const t = useTranslations("Error");
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <div className="container-page flex flex-col items-center py-24 text-center" role="alert">
      <h1 className="text-3xl font-semibold tracking-tight">{t("title")}</h1>
      <p className="mt-3 max-w-md text-muted-foreground">{t("description")}</p>
      {error.digest ? <p className="mt-2 font-mono text-xs text-muted-foreground">{error.digest}</p> : null}
      <button type="button" onClick={() => retry()} className={`${buttonVariants({ size: "lg" })} mt-8`}>
        {t("retry")}
      </button>
    </div>
  );
}
