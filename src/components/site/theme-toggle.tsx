"use client";

import { useTranslations } from "next-intl";
import { Moon, Sun } from "lucide-react";

export function ThemeToggle() {
  const t = useTranslations("Common.theme");
  return (
    <button
      type="button"
      aria-label={t("toggle")}
      title={t("toggle")}
      className="flex size-9 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
      onClick={() => {
        const dark = document.documentElement.classList.toggle("dark");
        try {
          localStorage.setItem("slod-theme", dark ? "dark" : "light");
        } catch {
          // storage unavailable: theme applies for this page only
        }
      }}
    >
      <Sun className="size-5 dark:hidden" aria-hidden="true" />
      <Moon className="hidden size-5 dark:block" aria-hidden="true" />
    </button>
  );
}
