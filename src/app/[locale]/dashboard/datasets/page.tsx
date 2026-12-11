import { Suspense } from "react";
import type { Metadata } from "next";
import { getFormatter, getTranslations, setRequestLocale } from "next-intl/server";
import { getPathname, Link } from "@/i18n/navigation";
import { asLocale, type Locale } from "@/i18n/routing";
import { codeText } from "@/i18n/codes";
import { buttonVariants } from "@/components/ui/button";
import { EmptyState } from "@/components/catalogue/empty-state";
import { requirePageAccess } from "@/server/authz";
import { proposeUpdateAction } from "@/server/actions/contributions";
import { listOwnPublishedDatasets } from "@/server/modules/contributions/service";

export async function generateMetadata({ params }: PageProps<"/[locale]/dashboard/datasets">): Promise<Metadata> {
  const t = await getTranslations({ locale: asLocale((await params).locale), namespace: "Dashboard.datasets" });
  return { title: t("title"), robots: { index: false, follow: false } };
}

export default async function OwnDatasetsPage({ params, searchParams }: PageProps<"/[locale]/dashboard/datasets">) {
  const locale = asLocale((await params).locale);
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "Dashboard.datasets" });
  return (
    <>
      <h1 className="text-3xl font-semibold tracking-tight">{t("title")}</h1>
      <p className="mt-2 max-w-2xl text-muted-foreground">{t("intro")}</p>
      <Suspense fallback={<div className="mt-6 h-40 animate-pulse rounded-xl bg-muted" aria-hidden="true" />}>
        <Body locale={locale} searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function Body({ locale, searchParams }: { locale: Locale; searchParams: PageProps<"/[locale]/dashboard/datasets">["searchParams"] }) {
  const actor = await requirePageAccess("dashboard.view", { returnTo: getPathname({ href: "/dashboard/datasets", locale }), locale });
  const t = await getTranslations({ locale, namespace: "Dashboard" });
  const errorsT = await getTranslations({ locale, namespace: "Submit.errors" });
  const format = await getFormatter({ locale });
  const { error } = await searchParams;
  const datasets = await listOwnPublishedDatasets(actor);

  return (
    <div className="mt-6 space-y-4">
      {error ? (
        <p role="alert" className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive">
          {codeText(errorsT, typeof error === "string" ? error : null, "generic")}
        </p>
      ) : null}
      {datasets.length === 0 ? (
        <EmptyState>{t("datasets.none")}</EmptyState>
      ) : (
        <ul className="divide-y rounded-xl border bg-card">
          {datasets.map((d) => {
            const open = d.submissions[0];
            return (
              <li key={d.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
                <div className="min-w-0">
                  <Link href={`/datasets/${d.slug}`} className="font-medium hover:underline">
                    {d.title}
                  </Link>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {t("updated", { date: format.dateTime(d.updatedAt, { dateStyle: "medium" }) })}
                  </p>
                </div>
                {open ? (
                  <Link href={`/dashboard/submissions/${open.id}`} className="text-sm text-primary hover:underline">
                    {t("datasets.openUpdate")}
                  </Link>
                ) : (
                  <form action={proposeUpdateAction}>
                    <input type="hidden" name="datasetId" value={d.id} />
                    <input type="hidden" name="locale" value={locale} />
                    <button type="submit" className={buttonVariants({ variant: "outline" })} disabled={!actor.emailVerified}>
                      {t("datasets.proposeUpdate")}
                    </button>
                  </form>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
