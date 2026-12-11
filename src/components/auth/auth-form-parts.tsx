"use client";

import { useTranslations } from "next-intl";
import { authClient } from "@/lib/auth-client";
import { buttonVariants } from "@/components/ui/button";

export type Providers = { github: boolean; google: boolean };

export function Field({
  id,
  label,
  hint,
  ...input
}: React.InputHTMLAttributes<HTMLInputElement> & { id: string; label: string; hint?: string }) {
  return (
    <div>
      <label htmlFor={id} className="block text-sm font-medium">
        {label}
      </label>
      <input
        id={id}
        name={id}
        aria-describedby={hint ? `${id}-hint` : undefined}
        className="mt-1 block h-10 w-full rounded-md border bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
        {...input}
      />
      {hint ? (
        <p id={`${id}-hint`} className="mt-1 text-xs text-muted-foreground">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

export function FormMessage({ kind, children }: { kind: "error" | "success"; children: React.ReactNode }) {
  return kind === "error" ? (
    <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
      {children}
    </p>
  ) : (
    <p role="status" className="rounded-md bg-primary/10 p-3 text-sm text-primary">
      {children}
    </p>
  );
}

export function SocialButtons({ providers, callbackURL }: { providers: Providers; callbackURL: string }) {
  const t = useTranslations("Auth");
  const enabled = (["github", "google"] as const).filter((p) => providers[p]);
  if (enabled.length === 0) return null;
  return (
    <div className="grid gap-2">
      {enabled.map((provider) => (
        <button
          key={provider}
          type="button"
          className={`${buttonVariants({ variant: "outline", size: "lg" })} w-full`}
          onClick={() =>
            authClient.signIn.social({
              provider,
              callbackURL,
              // Failures come back to the sign-in page as `?error=`.
              errorCallbackURL: `/sign-in?next=${encodeURIComponent(callbackURL)}`,
            })
          }
        >
          {provider === "github" ? t("continueWithGithub") : t("continueWithGoogle")}
        </button>
      ))}
    </div>
  );
}
