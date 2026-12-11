import { Suspense } from "react";
import type { Metadata } from "next";
import { getFormatter, getTranslations, setRequestLocale } from "next-intl/server";
import { getPathname, Link } from "@/i18n/navigation";
import { asLocale, type Locale } from "@/i18n/routing";
import { inputClass, one, PageHeading, pageNumber, Skeleton } from "@/components/admin/admin-ui";
import { EmptyState } from "@/components/catalogue/empty-state";
import { Pagination } from "@/components/catalogue/pagination";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { requirePageAccess } from "@/server/authz";
import { DATASET_STATUS_FILTERS, listAdminDatasets, type DatasetStatusFilter } from "@/server/modules/administration/datasets";

export async function generateMetadata({ params }: PageProps<"/[locale]/admin/datasets">): Promise<Metadata> {
  const t = await getTranslations({ locale: asLocale((await params).locale), namespace: "Admin.datasets" });
  return { title: t("title"), robots: { index: false, follow: false } };
}

export default async function AdminDatasetsPage({ params, searchParams }: PageProps<"/[locale]/admin/datasets">) {
  const locale = asLocale((await params).locale);
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "Admin.datasets" });
  return (
    <>
      <PageHeading title={t("title")} intro={t("intro")} />
      <Suspense fallback={<Skeleton />}>
        <Body locale={locale} searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function Body({ locale, searchParams }: { locale: Locale; searchParams: PageProps<"/[locale]/admin/datasets">["searchParams"] }) {
  const actor = await requirePageAccess("dataset.edit", { returnTo: getPathname({ href: "/admin/datasets", locale }), locale });
  const sp = await searchParams;
  const q = one(sp.q) ?? "";
  const statusRaw = one(sp.status) ?? "all";
  const status: DatasetStatusFilter = (DATASET_STATUS_FILTERS as readonly string[]).includes(statusRaw)
    ? (statusRaw as DatasetStatusFilter)
    : "all";
  const list = await listAdminDatasets(actor, { q, status, page: pageNumber(sp.page) });
  const t = await getTranslations({ locale, namespace: "Admin" });
  const enums = await getTranslations({ locale, namespace: "Enums" });
  const format = await getFormatter({ locale });
  const hrefFor = (p: number) => `/admin/datasets?${new URLSearchParams({ q, status, page: String(p) })}`;

  return (
    <div className="mt-6 space-y-6">
      <form method="get" className="flex flex-wrap items-end gap-3 rounded-md border bg-card p-4">
        <label className="min-w-56 flex-1 text-sm">
          <span className="block font-medium">{t("datasets.searchLabel")}</span>
          <input type="search" name="q" defaultValue={q} className={`${inputClass} h-9`} />
        </label>
        <label className="text-sm">
          <span className="block font-medium">{t("common.status")}</span>
          <select name="status" defaultValue={status} className={`${inputClass} h-9`}>
            {DATASET_STATUS_FILTERS.map((s) => (
              <option key={s} value={s}>
                {t(`datasets.statusFilter.${s}`)}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" className={buttonVariants({ variant: "outline" })}>
          {t("common.apply")}
        </button>
        <p className="ml-auto text-sm text-muted-foreground" role="status">
          {t("common.count", { count: list.total })}
        </p>
      </form>
      {list.items.length === 0 ? (
        <EmptyState>{t("common.empty")}</EmptyState>
      ) : (
        <ul className="divide-y rounded-md border bg-card">
          {list.items.map((d) => (
            <li key={d.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
              <div className="min-w-0">
                <Link href={`/admin/datasets/${d.id}`} className="font-medium hover:underline">
                  {d.title}
                </Link>
                <p className="mt-1 text-xs text-muted-foreground">
                  {t("datasets.version", { version: d.version })} · {t("datasets.by", { name: d.contributor.displayName })} ·{" "}
                  {format.dateTime(d.updatedAt, { dateStyle: "medium" })}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {d.featured ? <Badge variant="outline">{t("datasets.featured")}</Badge> : null}
                <Badge variant="muted">{enums(`VerificationLevel.${d.verificationLevel}`)}</Badge>
                <Badge variant={d.publicationStatus === "ARCHIVED" ? "warning" : "primary"}>
                  {enums(`PublicationStatus.${d.publicationStatus}`)}
                </Badge>
              </div>
            </li>
          ))}
        </ul>
      )}
      <Pagination page={list.page} pageCount={list.pageCount} hrefFor={hrefFor} />
    </div>
  );
}
