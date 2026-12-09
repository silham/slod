"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Check, Copy } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** Copies text to the clipboard and announces the result to screen readers. */
export function CopyButton({
  text,
  label,
  variant = "outline",
  className,
}: {
  text: string;
  label: string;
  variant?: "outline" | "ghost" | "secondary";
  className?: string;
}) {
  const t = useTranslations("Common");
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");

  return (
    <button
      type="button"
      className={cn(buttonVariants({ variant, size: "lg" }), className)}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setState("copied");
        } catch {
          setState("failed");
        }
        setTimeout(() => setState("idle"), 2000);
      }}
    >
      {state === "copied" ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
      {label}
      <span role="status" className="sr-only">
        {state === "copied" ? t("copied") : state === "failed" ? t("copyFailed") : ""}
      </span>
    </button>
  );
}
