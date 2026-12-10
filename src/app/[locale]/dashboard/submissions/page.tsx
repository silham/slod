import { Suspense } from "react";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { getPathname, Link } from "@/i18n/navigation";
import { asLocale, type Locale } from "@/i18n/routing";
import { codeText } from "@/i18n/codes";
import { buttonVariants } from "@/components/ui/button";
import { SubmissionList } from "@/components/dashboard/submission-list";
import { requirePageAccess } from "@/server/authz";
import { listOwnSubmissions } from "@/server/modules/contributions/service";

export async function generateMetadata({ params }: PageProps<"/[locale]/dashboard/submissions">): Promise<Metadata> {
  const t = await getTranslations({ locale: asLocale((await params).locale), namespace: "Dashboard.submissions" });
  return { title: t("title"), robots: { index: false, follow: false } };
}

export default async function SubmissionsPage({ params, searchParams }: PageProps<"/[locale]/dashboard/submissions">) {
  const locale = asLocale((await params).locale);
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "Dashboard" });
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">{t("submissions.title")}</h1>
          <p className="mt-2 text-muted-foreground">{t("submissions.intro")}</p>
        </div>
        <Link href="/submit" className={buttonVariants()}>
          {t("newSubmission")}
        </Link>
      </div>
      <Suspense fallback={<div className="mt-6 h-40 animate-pulse rounded-xl bg-muted" aria-hidden="true" />}>
        <Body locale={locale} searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function Body({
  locale,
  searchParams,
}: {
  locale: Locale;
  searchParams: PageProps<"/[locale]/dashboard/submissions">["searchParams"];
}) {
  const actor = await requirePageAccess("dashboard.view", { returnTo: getPathname({ href: "/dashboard/submissions", locale }), locale });
  const errorsT = await getTranslations({ locale, namespace: "Submit.errors" });
  const { error } = await searchParams;
  const rows = await listOwnSubmissions(actor);
  return (
    <div className="mt-6 space-y-4">
      {error ? (
        <p role="alert" className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive">
          {codeText(errorsT, typeof error === "string" ? error : null, "generic")}
        </p>
      ) : null}
      <SubmissionList rows={rows} locale={locale} />
    </div>
  );
}
