"use client";

import { useTranslations } from "next-intl";
import { buttonVariants } from "@/components/ui/button";
import { deleteDraftAction } from "@/server/actions/contributions";

export function DeleteDraftButton({ id, locale }: { id: string; locale: string }) {
  const t = useTranslations("Submit");
  return (
    <form
      action={deleteDraftAction}
      onSubmit={(event) => {
        if (!window.confirm(t("deleteConfirm"))) event.preventDefault();
      }}
    >
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="locale" value={locale} />
      <button type="submit" className={buttonVariants({ variant: "destructive" })}>
        {t("deleteDraft")}
      </button>
    </form>
  );
}
