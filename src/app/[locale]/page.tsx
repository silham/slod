import type { Metadata } from "next";
import { getFormatter, getTranslations, setRequestLocale } from "next-intl/server";
import { Link, getPathname } from "@/i18n/navigation";
import { asLocale } from "@/i18n/routing";
import { DatasetList } from "@/components/catalogue/dataset-card";
import { EmptyState } from "@/components/catalogue/empty-state";
import { Section } from "@/components/catalogue/section";
import { SearchForm } from "@/components/catalogue/search-form";
import {
  getCatalogueStats,
  getFeaturedDatasets,
  getHomeSources,
  getRecentDatasets,
  getTopicTags,
  listCategories,
} from "@/server/modules/catalogue/queries";

export const metadata: Metadata = { alternates: { canonical: "/" } };

export default async function HomePage({ params }: PageProps<"/[locale]">) {
  const locale = asLocale((await params).locale);
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "Home" });
  const tCommon = await getTranslations({ locale, namespace: "Common" });
  const tEnums = await getTranslations({ locale, namespace: "Enums" });
  const format = await getFormatter({ locale });

  const [stats, topics, recent, categories, sources, featured] = await Promise.all([
    getCatalogueStats(),
    getTopicTags(8),
    getRecentDatasets("published", 6),
    listCategories(),
    getHomeSources(8),
    getFeaturedDatasets(3),
  ]);

  const datasetsPath = getPathname({ href: "/datasets", locale });
  const summary = [
    { key: "datasets", value: stats.datasets, href: "/datasets" },
    { key: "sources", value: stats.sources, href: "/sources" },
    { key: "categories", value: stats.categories, href: "/categories" },
    { key: "contributors", value: stats.contributors, href: "/contributors" },
  ] as const;

  return (
    <>
      {/* 1. Introduction and search */}
      <section className="border-b bg-card">
        <div className="container-page py-10 sm:py-14">
          <div className="max-w-3xl">
            <h1 className="heading-serif text-4xl sm:text-5xl">{t("heroTitle")}</h1>
            <p className="mt-4 max-w-2xl text-base text-muted-foreground sm:text-lg">{t("heroDescription")}</p>
            <div className="mt-7">
              <SearchForm
                action={datasetsPath}
                label={t("searchLabel")}
                placeholder={t("searchPlaceholder")}
                submitLabel={tCommon("search")}
                size="lg"
              />
            </div>
            {topics.length > 0 ? (
              <div className="mt-4 flex flex-wrap items-baseline gap-x-3 gap-y-2 text-sm">
                <h2 className="text-muted-foreground">{t("topicsLabel")}:</h2>
                <ul className="flex flex-wrap gap-x-3 gap-y-1">
                  {topics.map((topic) => (
                    <li key={topic.slug}>
                      <Link
                        href={{ pathname: "/datasets", query: { q: topic.name } }}
                        className="text-primary underline decoration-primary/30 underline-offset-4 hover:decoration-primary"
                      >
                        {topic.name}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
          <section aria-label={t("summaryLabel")} className="mt-8 border-t pt-4">
            <ul className="flex flex-wrap gap-x-6 gap-y-1 font-mono text-sm text-muted-foreground tabular-nums">
              {summary.map((s) => (
                <li key={s.key}>
                  <Link href={s.href} className="hover:text-foreground hover:underline">
                    {t(`summary.${s.key}`, { count: s.value })}
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </section>

      <div className="container-page">
        {/* 2. Recently added */}
        <Section id="recent" title={t("recentHeading")} action={{ href: "/datasets", label: tCommon("viewAll") }}>
          {recent.length > 0 ? (
            <DatasetList datasets={recent} />
          ) : (
            <EmptyState>
              <p>{t("emptyDatasets")}</p>
              <Link href="/contribute" className="mt-2 inline-block font-medium text-primary hover:underline">
                {t("contributeLink")}
              </Link>
            </EmptyState>
          )}
        </Section>

        {/* 3. Categories: compact directory */}
        <Section id="categories" title={t("categoriesHeading")} action={{ href: "/categories", label: tCommon("viewAll") }}>
          <ul className="grid gap-x-10 sm:grid-cols-2 lg:grid-cols-3">
            {categories.map((c) => (
              <li key={c.slug} className="border-b">
                <Link
                  href={`/categories/${c.slug}`}
                  className="flex items-baseline justify-between gap-4 py-2.5 text-sm hover:text-primary hover:underline"
                >
                  <span className="font-medium">{c.name}</span>
                  <span className="meta shrink-0">{format.number(c.datasetCount)}</span>
                </Link>
              </li>
            ))}
          </ul>
        </Section>

        {/* 4. Sources and institutions */}
        <Section
          id="sources"
          title={t("sourcesHeading")}
          description={t("sourcesDescription")}
          action={{ href: "/sources", label: tCommon("viewAll") }}
        >
          {sources.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left text-xs text-muted-foreground">
                    <th scope="col" className="py-2 pr-4 font-medium">
                      {t("sourcesTable.name")}
                    </th>
                    <th scope="col" className="hidden py-2 pr-4 font-medium sm:table-cell">
                      {t("sourcesTable.type")}
                    </th>
                    <th scope="col" className="py-2 text-right font-medium">
                      {t("sourcesTable.datasets")}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {sources.map((s) => (
                    <tr key={s.slug}>
                      <td className="py-2.5 pr-4">
                        <Link href={`/sources/${s.slug}`} className="font-medium hover:text-primary hover:underline">
                          {s.name}
                        </Link>
                        {s.acronym ? <span className="text-muted-foreground"> ({s.acronym})</span> : null}
                      </td>
                      <td className="hidden py-2.5 pr-4 text-muted-foreground sm:table-cell">
                        {tEnums(`InstitutionType.${s.institutionType}`)}
                      </td>
                      <td className="meta py-2.5 text-right">{format.number(s._count.datasets)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyState>{t("emptySources")}</EmptyState>
          )}
        </Section>

        {/* 5. Featured */}
        {featured.length > 0 ? (
          <Section id="featured" title={t("featuredHeading")}>
            <div className="rule-gold">
              <DatasetList datasets={featured} />
            </div>
          </Section>
        ) : null}

        {/* 6. Contribution */}
        <section aria-labelledby="contribute-heading" className="my-10 rounded-md border bg-card p-6 sm:p-8">
          <h2 id="contribute-heading" className="heading-serif text-2xl">
            {t("contributeHeading")}
          </h2>
          <p className="mt-2 max-w-3xl text-muted-foreground">{t("contributeBody")}</p>
          <p className="mt-4 flex flex-wrap gap-x-6 gap-y-2 text-sm font-medium">
            <Link href="/contribute" className="text-primary hover:underline">
              {t("contributeLink")}
            </Link>
            <Link href="/policies/review" className="text-primary hover:underline">
              {t("reviewPolicyLink")}
            </Link>
          </p>
        </section>
      </div>
    </>
  );
}
