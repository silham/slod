import type { Metadata } from "next";
import { getFormatter, getTranslations, setRequestLocale } from "next-intl/server";
import { ArrowRight, Building2, Compass, FileSearch, Link2 } from "lucide-react";
import { Link, getPathname } from "@/i18n/navigation";
import { asLocale } from "@/i18n/routing";
import { buttonVariants } from "@/components/ui/button";
import { DatasetGrid } from "@/components/catalogue/dataset-card";
import { EmptyState } from "@/components/catalogue/empty-state";
import { Section } from "@/components/catalogue/section";
import { SearchForm } from "@/components/catalogue/search-form";
import {
  getCatalogueStats,
  getContributorHighlights,
  getFeaturedDatasets,
  getFeaturedSources,
  getRecentDatasets,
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

  const [stats, categories, featured, recent, updated, sources, contributors] = await Promise.all([
    getCatalogueStats(),
    listCategories(),
    getFeaturedDatasets(3),
    getRecentDatasets("published", 6),
    getRecentDatasets("updated", 3),
    getFeaturedSources(6),
    getContributorHighlights(4),
  ]);

  const datasetsPath = getPathname({ href: "/datasets", locale });
  const statItems = [
    { key: "datasets", value: stats.datasets, href: "/datasets" },
    { key: "contributors", value: stats.contributors, href: "/contributors" },
    { key: "sources", value: stats.sources, href: "/sources" },
    { key: "categories", value: stats.categories, href: "/categories" },
  ] as const;

  return (
    <>
      {/* Hero */}
      <section className="border-b bg-gradient-to-b from-accent/60 to-background">
        <div className="container-page py-16 sm:py-24">
          <div className="max-w-3xl">
            <h1 className="text-4xl font-semibold tracking-tight text-balance sm:text-5xl">{t("heroTitle")}</h1>
            <p className="mt-4 text-lg text-muted-foreground">{t("heroDescription")}</p>
            <div className="mt-8">
              <SearchForm
                action={datasetsPath}
                label={t("searchLabel")}
                placeholder={t("searchPlaceholder")}
                submitLabel={tCommon("search")}
                size="lg"
              />
            </div>
            <div className="mt-6 flex flex-wrap gap-3">
              <Link href="/datasets" className={buttonVariants({ size: "lg" })}>
                {t("exploreDatasets")}
                <ArrowRight data-icon="inline-end" aria-hidden="true" />
              </Link>
              <Link href="/contribute" className={buttonVariants({ variant: "outline", size: "lg" })}>
                {t("contributeDataset")}
              </Link>
            </div>
          </div>
        </div>
      </section>

      <div className="container-page">
        {/* Live statistics — real counts only */}
        <section aria-labelledby="stats-heading" className="py-10">
          <h2 id="stats-heading" className="sr-only">
            {t("statsHeading")}
          </h2>
          <dl className="grid grid-cols-2 gap-4 md:grid-cols-4">
            {statItems.map((s) => (
              <div key={s.key} className="rounded-xl border bg-card p-5">
                <dt className="text-sm text-muted-foreground">
                  <Link href={s.href} className="hover:underline">
                    {t(`stats.${s.key}`)}
                  </Link>
                </dt>
                <dd className="mt-1 text-3xl font-semibold tabular-nums">{format.number(s.value)}</dd>
              </div>
            ))}
          </dl>
        </section>

        {/* Categories */}
        <Section id="categories" title={t("categoriesHeading")} action={{ href: "/categories", label: tCommon("viewAll") }}>
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {categories.map((c) => (
              <li key={c.slug}>
                <Link
                  href={`/categories/${c.slug}`}
                  className="flex h-full flex-col rounded-xl border bg-card p-4 transition-colors hover:border-primary/40 hover:bg-accent/40"
                >
                  <span className="font-medium">{c.name}</span>
                  <span className="mt-1 text-xs text-muted-foreground">{tCommon("datasetsCount", { count: c.datasetCount })}</span>
                </Link>
              </li>
            ))}
          </ul>
        </Section>

        {/* Featured */}
        {featured.length > 0 ? (
          <Section id="featured" title={t("featuredHeading")}>
            <DatasetGrid datasets={featured} />
          </Section>
        ) : null}

        {/* Recently published */}
        <Section id="recent" title={t("recentHeading")} action={{ href: "/datasets", label: tCommon("viewAll") }}>
          {recent.length > 0 ? (
            <DatasetGrid datasets={recent} />
          ) : (
            <EmptyState>
              <p>{t("emptyDatasets")}</p>
              <Link href="/contribute" className="mt-3 inline-block font-medium text-primary hover:underline">
                {t("contributeDataset")}
              </Link>
            </EmptyState>
          )}
        </Section>

        {/* Recently updated */}
        {updated.length > 0 ? (
          <Section id="updated" title={t("updatedHeading")} action={{ href: "/datasets?sort=updated", label: tCommon("viewAll") }}>
            <DatasetGrid datasets={updated} />
          </Section>
        ) : null}

        {/* Featured sources */}
        <Section
          id="sources"
          title={t("sourcesHeading")}
          description={t("sourcesDescription")}
          action={{ href: "/sources", label: tCommon("viewAll") }}
        >
          {sources.length > 0 ? (
            <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {sources.map((s) => (
                <li key={s.slug}>
                  <Link
                    href={`/sources/${s.slug}`}
                    className="flex h-full items-start gap-3 rounded-xl border bg-card p-4 transition-colors hover:border-primary/40"
                  >
                    <Building2 className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden="true" />
                    <span>
                      <span className="block font-medium">
                        {s.name}
                        {s.acronym ? <span className="text-muted-foreground"> ({s.acronym})</span> : null}
                      </span>
                      <span className="mt-1 block text-xs text-muted-foreground">
                        {tEnums(`InstitutionType.${s.institutionType}`)} · {tCommon("datasetsCount", { count: s._count.datasets })}
                      </span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState>{t("emptySources")}</EmptyState>
          )}
        </Section>

        {/* How SLOD works */}
        <Section id="how" title={t("howHeading")}>
          <ol className="grid gap-4 md:grid-cols-3">
            {(
              [
                ["discover", Compass],
                ["understand", FileSearch],
                ["access", Link2],
              ] as const
            ).map(([key, Icon], i) => (
              <li key={key} className="rounded-xl border bg-card p-6">
                <Icon className="size-6 text-primary" aria-hidden="true" />
                <h3 className="mt-3 font-semibold">
                  <span className="sr-only">{i + 1}. </span>
                  {t(`howSteps.${key}.title`)}
                </h3>
                <p className="mt-2 text-sm text-muted-foreground">{t(`howSteps.${key}.body`)}</p>
              </li>
            ))}
          </ol>
        </Section>

        {/* How to contribute + contributor highlights */}
        <div className="grid gap-x-10 lg:grid-cols-2">
          <Section id="contribute" title={t("contributeHeading")} action={{ href: "/contribute", label: tCommon("learnMore") }}>
            <ol className="space-y-3">
              {(["account", "submit", "document", "review"] as const).map((key, i) => (
                <li key={key} className="flex gap-3">
                  <span
                    className="flex size-7 shrink-0 items-center justify-center rounded-full bg-primary text-sm font-semibold text-primary-foreground"
                    aria-hidden="true"
                  >
                    {i + 1}
                  </span>
                  <span className="pt-0.5 text-sm">{t(`contributeSteps.${key}`)}</span>
                </li>
              ))}
            </ol>
          </Section>

          <Section id="contributors" title={t("contributorsHeading")} action={{ href: "/contributors", label: tCommon("viewAll") }}>
            {contributors.length > 0 ? (
              <ul className="space-y-3">
                {contributors.map((c) => (
                  <li key={c.username}>
                    <Link
                      href={`/contributors/${c.username}`}
                      className="flex items-center gap-3 rounded-xl border bg-card p-3 hover:border-primary/40"
                    >
                      <span
                        className="flex size-10 shrink-0 items-center justify-center rounded-full bg-accent font-semibold text-accent-foreground"
                        aria-hidden="true"
                      >
                        {c.displayName.slice(0, 1)}
                      </span>
                      <span className="min-w-0">
                        <span className="block font-medium">{c.displayName}</span>
                        <span className="block text-xs text-muted-foreground">{tCommon("datasetsCount", { count: c.datasetCount })}</span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState>{t("emptyContributors")}</EmptyState>
            )}
          </Section>
        </div>

        {/* About */}
        <Section id="about" title={t("aboutHeading")} action={{ href: "/about", label: tCommon("learnMore") }}>
          <div className="rounded-xl border bg-card p-6">
            <p className="max-w-3xl text-muted-foreground">{t("aboutBody")}</p>
            <p className="mt-4 max-w-3xl text-sm font-medium">{tCommon("independenceNotice")}</p>
          </div>
        </Section>
      </div>
    </>
  );
}
