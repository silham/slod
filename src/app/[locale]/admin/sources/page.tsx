import { Suspense } from "react";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { getPathname, Link } from "@/i18n/navigation";
import { asLocale, type Locale } from "@/i18n/routing";
import { inputClass, one, PageHeading, pageNumber, Skeleton } from "@/components/admin/admin-ui";
import { EmptyState } from "@/components/catalogue/empty-state";
import { Pagination } from "@/components/catalogue/pagination";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { requirePageAccess } from "@/server/authz";
import { DISCOVERY_STATUSES, listAdminSources, SOURCE_FILTERS, type SourceFilter } from "@/server/modules/administration/sources";

export async function generateMetadata({ params }: PageProps<"/[locale]/admin/sources">): Promise<Metadata> {
  const t = await getTranslations({ locale: asLocale((await params).locale), namespace: "Admin.sources" });
  return { title: t("title"), robots: { index: false, follow: false } };
}

export default async function AdminSourcesPage({ params, searchParams }: PageProps<"/[locale]/admin/sources">) {
  const locale = asLocale((await params).locale);
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "Admin.sources" });
  return (
    <>
      <PageHeading title={t("title")} intro={t("intro")} />
      <Suspense fallback={<Skeleton />}>
        <Body locale={locale} searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function Body({ locale, searchParams }: { locale: Locale; searchParams: PageProps<"/[locale]/admin/sources">["searchParams"] }) {
  const actor = await requirePageAccess("source.manage", { returnTo: getPathname({ href: "/admin/sources", locale }), locale });
  const sp = await searchParams;
  const q = one(sp.q) ?? "";
  const filterRaw = one(sp.filter) ?? "all";
  const filter: SourceFilter = (SOURCE_FILTERS as readonly string[]).includes(filterRaw) ? (filterRaw as SourceFilter) : "all";
  const statusRaw = one(sp.status) ?? "";
  const status = (DISCOVERY_STATUSES as readonly string[]).includes(statusRaw)
    ? (statusRaw as (typeof DISCOVERY_STATUSES)[number])
    : undefined;
  const list = await listAdminSources(actor, { q, filter, status, page: pageNumber(sp.page) });
  const t = await getTranslations({ locale, namespace: "Admin" });
  const enums = await getTranslations({ locale, namespace: "Enums" });
  const hrefFor = (p: number) => `/admin/sources?${new URLSearchParams({ q, filter, status: status ?? "", page: String(p) })}`;

  return (
    <div className="mt-6 space-y-6">
      <form method="get" className="flex flex-wrap items-end gap-3 rounded-md border bg-card p-4">
        <label className="min-w-56 flex-1 text-sm">
          <span className="block font-medium">{t("sources.searchLabel")}</span>
          <input type="search" name="q" defaultValue={q} className={`${inputClass} h-9`} />
        </label>
        <label className="text-sm">
          <span className="block font-medium">{t("sources.visibility")}</span>
          <select name="filter" defaultValue={filter} className={`${inputClass} h-9`}>
            {SOURCE_FILTERS.map((f) => (
              <option key={f} value={f}>
                {t(`common.${f}`)}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm">
          <span className="block font-medium">{t("common.status")}</span>
          <select name="status" defaultValue={status ?? ""} className={`${inputClass} h-9`}>
            <option value="">{t("sources.anyStatus")}</option>
            {DISCOVERY_STATUSES.map((s) => (
              <option key={s} value={s}>
                {enums(`SourceDiscoveryStatus.${s}`)}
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
          {list.items.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
              <div className="min-w-0">
                <Link href={`/admin/sources/${s.id}`} className="font-medium hover:underline">
                  {s.name}
                  {s.acronym ? ` (${s.acronym})` : ""}
                </Link>
                <p className="mt-1 text-xs text-muted-foreground">
                  {enums(`InstitutionType.${s.institutionType}`)} ·{" "}
                  {t("sources.counts", { publications: s._count.publications, datasets: s._count.datasets })}
                </p>
              </div>
              <div className="flex gap-2">
                <Badge variant="muted">{enums(`SourceDiscoveryStatus.${s.discoveryStatus}`)}</Badge>
                <Badge variant={s.isPublic ? "primary" : "outline"}>{s.isPublic ? t("common.public") : t("common.private")}</Badge>
              </div>
            </li>
          ))}
        </ul>
      )}
      <Pagination page={list.page} pageCount={list.pageCount} hrefFor={hrefFor} />
    </div>
  );
}
