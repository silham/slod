import { Suspense } from "react";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { getPathname, Link } from "@/i18n/navigation";
import { asLocale, type Locale } from "@/i18n/routing";
import { codeText } from "@/i18n/codes";
import { buttonVariants } from "@/components/ui/button";
import { requirePageAccess } from "@/server/authz";
import { startSubmissionAction } from "@/server/actions/contributions";

const TYPES = ["EXTERNAL_REPOSITORY", "DIRECT_UPLOAD", "GOVERNMENT_SOURCE"] as const;

export async function generateMetadata({ params }: PageProps<"/[locale]/submit">): Promise<Metadata> {
  const t = await getTranslations({ locale: asLocale((await params).locale), namespace: "Submit" });
  return { title: t("startTitle"), robots: { index: false, follow: false } };
}

export default async function SubmitStartPage({ params, searchParams }: PageProps<"/[locale]/submit">) {
  const locale = asLocale((await params).locale);
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "Submit" });
  return (
    <div className="container-page max-w-4xl py-10">
      <h1 className="heading-serif text-3xl">{t("startTitle")}</h1>
      <p className="mt-3 max-w-2xl text-muted-foreground">{t("startIntro")}</p>
      <Link href="/contribute" className="mt-2 inline-block text-sm text-primary hover:underline">
        {t("guidelinesLink")}
      </Link>
      <Suspense fallback={<div className="mt-8 h-64 animate-pulse rounded-md bg-muted" aria-hidden="true" />}>
        <StartChoices locale={locale} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function StartChoices({ locale, searchParams }: { locale: Locale; searchParams: PageProps<"/[locale]/submit">["searchParams"] }) {
  const actor = await requirePageAccess("dashboard.view", { returnTo: getPathname({ href: "/submit", locale }), locale });
  const t = await getTranslations({ locale, namespace: "Submit" });
  const dashboardT = await getTranslations({ locale, namespace: "Dashboard" });
  const error = (await searchParams).error;
  const errorsT = await getTranslations({ locale, namespace: "Submit.errors" });
  const errorText = error ? codeText(errorsT, typeof error === "string" ? error : null, "generic") : null;

  return (
    <div className="mt-8 space-y-6">
      {!actor.emailVerified ? (
        <p role="note" className="rounded-md bg-warning-surface p-4 text-sm text-warning">
          {dashboardT("emailUnverified")}
        </p>
      ) : null}
      {errorText ? (
        <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
          {errorText}
        </p>
      ) : null}
      <ul className="divide-y rounded-md border bg-card">
        {TYPES.map((type) => (
          <li key={type} className="grid items-center gap-x-6 gap-y-3 p-5 sm:grid-cols-[1fr_14rem]">
            <div>
              <h2 className="heading-serif text-lg">{t(`types.${type}.title`)}</h2>
              <p className="mt-1 text-sm text-muted-foreground">{t(`types.${type}.body`)}</p>
            </div>
            <form action={startSubmissionAction}>
              <input type="hidden" name="type" value={type} />
              <input type="hidden" name="locale" value={locale} />
              <button type="submit" className={`${buttonVariants({ variant: "outline" })} w-full`} disabled={!actor.emailVerified}>
                {t(`types.${type}.cta`)}
              </button>
            </form>
          </li>
        ))}
      </ul>
    </div>
  );
}
