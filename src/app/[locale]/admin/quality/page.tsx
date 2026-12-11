import { Suspense } from "react";
import type { Metadata } from "next";
import { getFormatter, getTranslations, setRequestLocale } from "next-intl/server";
import { getPathname, Link } from "@/i18n/navigation";
import { asLocale, type Locale } from "@/i18n/routing";
import { one, PageHeading, pageNumber, Skeleton } from "@/components/admin/admin-ui";
import { EmptyState } from "@/components/catalogue/empty-state";
import { ScrollRegion } from "@/components/catalogue/scroll-region";
import { Pagination } from "@/components/catalogue/pagination";
import { RunSummary } from "@/components/quality/check-results";
import { Badge } from "@/components/ui/badge";
import { can, requirePageAccess } from "@/server/authz";
import { listValidationRuns } from "@/server/modules/administration/quality";

export async function generateMetadata({ params }: PageProps<"/[locale]/admin/quality">): Promise<Metadata> {
  const t = await getTranslations({ locale: asLocale((await params).locale), namespace: "Admin.quality" });
  return { title: t("title"), robots: { index: false, follow: false } };
}

export default async function AdminQualityPage({ params, searchParams }: PageProps<"/[locale]/admin/quality">) {
  const locale = asLocale((await params).locale);
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "Admin.quality" });
  return (
    <>
      <PageHeading title={t("title")} intro={t("intro")} />
      <Suspense fallback={<Skeleton />}>
        <Body locale={locale} searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function Body({ locale, searchParams }: { locale: Locale; searchParams: PageProps<"/[locale]/admin/quality">["searchParams"] }) {
  const actor = await requirePageAccess("validation.read", { returnTo: getPathname({ href: "/admin/quality", locale }), locale });
  const sp = await searchParams;
  const runs = await listValidationRuns(actor, { page: pageNumber(one(sp.page)) });
  // The dataset's admin page needs editor rights; reviewers see the title only.
  const canEdit = can(actor, "dataset.edit");
  const t = await getTranslations({ locale, namespace: "Admin.quality" });
  const enums = await getTranslations({ locale, namespace: "Enums" });
  const format = await getFormatter({ locale });

  if (runs.items.length === 0) return <EmptyState className="mt-6">{t("empty")}</EmptyState>;
  return (
    <div className="mt-6 space-y-6">
      <ScrollRegion label={t("title")} className="rounded-md border bg-card">
        <table className="w-full text-left text-sm">
          <thead className="border-b bg-muted/50 text-xs text-muted-foreground">
            <tr>
              <th scope="col" className="px-4 py-2 font-medium">
                {t("columns.target")}
              </th>
              <th scope="col" className="px-4 py-2 font-medium">
                {t("columns.kind")}
              </th>
              <th scope="col" className="px-4 py-2 font-medium">
                {t("columns.status")}
              </th>
              <th scope="col" className="px-4 py-2 font-medium">
                {t("columns.summary")}
              </th>
              <th scope="col" className="px-4 py-2 font-medium">
                {t("columns.validator")}
              </th>
              <th scope="col" className="px-4 py-2 font-medium">
                {t("columns.finished")}
              </th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {runs.items.map((run) => (
              <tr key={run.id}>
                <td className="px-4 py-2">
                  {run.dataset && canEdit ? (
                    <Link href={`/admin/datasets/${run.dataset.id}`} className="text-primary hover:underline">
                      {run.dataset.title}
                    </Link>
                  ) : run.dataset ? (
                    run.dataset.title
                  ) : run.submission ? (
                    <Link href={`/admin/submissions/${run.submission.id}`} className="text-primary hover:underline">
                      {t("submission")}
                    </Link>
                  ) : (
                    "—"
                  )}
                </td>
                <td className="px-4 py-2 whitespace-nowrap">{enums(`ValidationRunKind.${run.kind}`)}</td>
                <td className="px-4 py-2">
                  <Badge variant={run.status === "FAILED" ? "warning" : "muted"}>{enums(`ValidationRunStatus.${run.status}`)}</Badge>
                </td>
                <td className="px-4 py-2">
                  <Link href={`/admin/quality/${run.id}`} className="inline-flex min-h-6 items-center text-primary hover:underline">
                    {run.kind === "AUTOMATED" && run.status === "COMPLETED" ? (
                      <RunSummary locale={locale} summary={run.summary} />
                    ) : (
                      t("viewRun")
                    )}
                  </Link>
                </td>
                <td className="px-4 py-2 font-mono text-xs">{run.validatorVersion}</td>
                <td className="px-4 py-2 whitespace-nowrap">
                  {run.finishedAt ? format.dateTime(run.finishedAt, { dateStyle: "medium", timeStyle: "short" }) : "—"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </ScrollRegion>
      <Pagination page={runs.page} pageCount={runs.pageCount} hrefFor={(p) => `/admin/quality?page=${p}`} />
    </div>
  );
}
