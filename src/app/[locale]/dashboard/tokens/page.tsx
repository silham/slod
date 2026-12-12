import { Suspense } from "react";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { ApiTokenForm } from "@/components/dashboard/api-token-form";
import { ApiTokenList } from "@/components/dashboard/api-token-list";
import { Link, getPathname } from "@/i18n/navigation";
import { asLocale, type Locale } from "@/i18n/routing";
import { requirePageAccess } from "@/server/authz";
import { TOKEN_LIMITS, listOwnApiTokens } from "@/server/modules/api-tokens/service";

export async function generateMetadata({ params }: PageProps<"/[locale]/dashboard/tokens">): Promise<Metadata> {
  const t = await getTranslations({ locale: asLocale((await params).locale), namespace: "Dashboard.tokens" });
  return { title: t("title"), robots: { index: false, follow: false } };
}

export default async function TokensPage({ params }: PageProps<"/[locale]/dashboard/tokens">) {
  const locale = asLocale((await params).locale);
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "Dashboard.tokens" });
  return (
    <>
      <h1 className="heading-serif text-3xl">{t("title")}</h1>
      <p className="mt-2 max-w-2xl text-muted-foreground">{t("intro")}</p>
      <p className="mt-2 text-sm">
        <Link href="/developers#submitting-datasets" className="text-primary hover:underline">
          {t("docs")}
        </Link>
      </p>
      <Suspense fallback={<div className="mt-6 h-64 animate-pulse rounded-md bg-muted" aria-hidden="true" />}>
        <Body locale={locale} />
      </Suspense>
    </>
  );
}

async function Body({ locale }: { locale: Locale }) {
  const actor = await requirePageAccess("dashboard.view", { returnTo: getPathname({ href: "/dashboard/tokens", locale }), locale });
  const t = await getTranslations({ locale, namespace: "Dashboard" });
  const tokens = await listOwnApiTokens(actor);
  const now = new Date();
  const active = tokens.filter((token) => !token.revokedAt && (!token.expiresAt || token.expiresAt > now)).length;
  return (
    <div className="mt-6 space-y-8">
      {actor.emailVerified ? (
        <ApiTokenForm activeCount={active} maxActive={TOKEN_LIMITS.activePerUser} />
      ) : (
        // Unverified accounts can still revoke what they have, but not mint new tokens.
        <p className="rounded-md bg-muted p-3 text-sm">{t("emailUnverified")}</p>
      )}
      <ApiTokenList tokens={tokens} locale={locale} />
    </div>
  );
}
