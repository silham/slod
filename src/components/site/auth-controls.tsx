"use client";

import { useTranslations } from "next-intl";
import { Link, useRouter } from "@/i18n/navigation";
import { authClient } from "@/lib/auth-client";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { hasAtLeast, normalizeRole } from "@/server/authz/roles";

/**
 * Sign-in / account controls. Rendered client-side so the rest of the header
 * can be part of the static shell.
 */
export function AuthControls({ stacked = false }: { stacked?: boolean }) {
  const t = useTranslations("Nav");
  const router = useRouter();
  const { data: session, isPending } = authClient.useSession();
  const wrap = cn("flex gap-2", stacked ? "flex-col" : "items-center");

  if (isPending) {
    return <div className={cn(wrap, "h-8 w-40")} aria-hidden="true" />;
  }

  if (session) {
    return (
      <div className={wrap}>
        {/* Cosmetic: /admin checks the role on the server. */}
        {hasAtLeast(normalizeRole((session.user as { role?: unknown }).role), "reviewer") ? (
          <Link href="/admin" className={buttonVariants({ variant: "ghost", size: "lg" })}>
            {t("admin")}
          </Link>
        ) : null}
        <Link href="/dashboard" className={buttonVariants({ variant: "ghost", size: "lg" })}>
          {t("dashboard")}
        </Link>
        <button
          type="button"
          className={buttonVariants({ variant: "outline", size: "lg" })}
          onClick={async () => {
            await authClient.signOut();
            router.refresh();
          }}
        >
          {t("signOut")}
        </button>
      </div>
    );
  }

  return (
    <div className={wrap}>
      <Link href="/sign-in" className={buttonVariants({ variant: "ghost", size: "lg" })}>
        {t("signIn")}
      </Link>
      <Link href="/sign-up" className={buttonVariants({ variant: "default", size: "lg" })}>
        {t("createAccount")}
      </Link>
    </div>
  );
}
