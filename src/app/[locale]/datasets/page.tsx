import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { getPathname } from "@/i18n/navigation";
import { asLocale, type Locale } from "@/i18n/routing";
import { DatasetList } from "@/components/catalogue/dataset-card";
import { EmptyState } from "@/components/catalogue/empty-state";
import { PageHeader } from "@/components/catalogue/section";
import { Pagination } from "@/components/catalogue/pagination";
import { SearchForm } from "@/components/catalogue/search-form";
import { ActiveFilters } from "@/components/discovery/active-filters";
import { FilterForm } from "@/components/discovery/filter-form";
import { SortLinks } from "@/components/discovery/sort-links";
import { hasActiveFilters, parseDiscoveryParams, toSearchParams } from "@/server/modules/discovery/params";
import { getFilterOptions, searchDatasets } from "@/server/modules/discovery/search";

/**
 * The unfiltered first page is the canonical, indexable listing. Searches,
 * filters, sorts and later pages stay crawlable (follow) but are not indexed:
 * they are near-endless permutations of the same records.
 */
export async function generateMetadata({ params, searchParams }: PageProps<"/[locale]/datasets">): Promise<Metadata> {
  const locale = asLocale((await params).locale);
  const t = await getTranslations({ locale, namespace: "Datasets" });
  // Decided from the parsed state, so stray parameters (utm_source, malformed values) do not de-index the listing.
  const query = parseDiscoveryParams(await searchParams);
  const hasQuery = hasActiveFilters(query) || query.page > 1 || query.sort !== "recent";
  return {
    title: t("title"),
    description: t("description"),
    alternates: { canonical: "/datasets" },
    ...(hasQuery ? { robots: { index: false, follow: true } } : {}),
  };
}

/**
 * Discovery renders per request and blocks until results are ready, instead of
 * streaming them behind a Suspense fallback: the search and filter forms must
 * work without JavaScript (streamed content is revealed by inline scripts) and
 * crawlers get complete HTML. Search results are cached, so this stays fast.
 */
export const instant = false;

export default async function DatasetsPage({ params, searchParams }: PageProps<"/[locale]/datasets">) {
  const locale = asLocale((await params).locale);
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "Datasets" });

  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      <DatasetsDiscovery locale={locale} searchParams={searchParams} />
    </>
  );
}

async function DatasetsDiscovery({
  locale,
  searchParams,
}: {
  locale: Locale;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const query = parseDiscoveryParams(await searchParams);
  const [result, options] = await Promise.all([searchDatasets(query), getFilterOptions()]);
  const t = await getTranslations({ locale, namespace: "Datasets" });
  const tCommon = await getTranslations({ locale, namespace: "Common" });
  const action = getPathname({ href: "/datasets", locale });

  const hrefForPage = (page: number) => {
    const qs = toSearchParams(query, { page }).toString();
    return `/datasets${qs ? `?${qs}` : ""}`;
  };

  return (
    <div className="container-page grid gap-8 py-8 lg:grid-cols-[17rem_1fr] lg:gap-10">
      <aside className="order-2 lg:order-1 lg:border-r lg:pr-8">
        <div className="lg:sticky lg:top-6">
          <FilterForm action={action} query={query} options={options} />
        </div>
      </aside>
      <div className="order-1 min-w-0 lg:order-2">
        <SearchForm
          action={action}
          label={t("searchLabel")}
          placeholder={t("searchPlaceholder")}
          submitLabel={tCommon("search")}
          defaultValue={query.q}
          hiddenParams={{
            category: query.category,
            subcategory: query.subcategory,
            source: query.source,
            contributor: query.contributor,
            format: query.format,
            license: query.license,
            verification: query.verification,
            host: query.host,
            geo: query.geo,
            year: query.year?.toString(),
            publishedFrom: query.publishedFrom,
            publishedTo: query.publishedTo,
            updatedFrom: query.updatedFrom,
            updatedTo: query.updatedTo,
          }}
        />
        <ActiveFilters query={query} options={options} />
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-b pb-3">
          <p role="status" className="text-sm font-medium">
            {t("resultsCount", { count: result.total })}
            {query.q ? <span className="text-muted-foreground"> {t("resultsFor", { query: query.q })}</span> : null}
          </p>
          <SortLinks query={query} />
        </div>
        <div>
          {result.items.length > 0 ? (
            <DatasetList datasets={result.items} headingLevel={2} className="border-t-0" />
          ) : (
            <EmptyState className="mt-4">
              <p className="font-medium text-foreground">{t("noResults")}</p>
              <p className="mt-1">{t("noResultsHint")}</p>
            </EmptyState>
          )}
        </div>
        <Pagination page={result.page} pageCount={result.pageCount} hrefFor={hrefForPage} />
      </div>
    </div>
  );
}
