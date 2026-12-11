"use client";

import { useTranslations } from "next-intl";
import { buttonVariants } from "@/components/ui/button";

/** Shown once polling for a background check has stopped without a result. */
export function StalledNotice({ onRetry }: { onRetry: () => void }) {
  const t = useTranslations("Submit");
  return (
    <div role="status" className="flex flex-wrap items-center gap-3 rounded-lg bg-muted p-3 text-sm text-muted-foreground">
      <p className="flex-1">{t("stalled")}</p>
      <button type="button" onClick={onRetry} className={buttonVariants({ variant: "outline", size: "sm" })}>
        {t("checkAgain")}
      </button>
    </div>
  );
}
