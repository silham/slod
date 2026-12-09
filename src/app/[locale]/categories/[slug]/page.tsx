import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { ArrowRight } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { asLocale } from "@/i18n/routing";
import { buttonVariants } from "@/components/ui/button";
import { DatasetGrid } from "@/components/catalogue/dataset-card";
import { EmptyState } from "@/components/catalogue/empty-state";
import { PageHeader, Section } from "@/components/catalogue/section";
import { getCategoryBySlug, getPrerenderDirectorySlugs, withPlaceholder } from "@/server/modules/catalogue/queries";

/**
 * Unknown or archived records get a real HTTP 404 from `src/proxy.ts`, which
 * checks existence and rewrites to the prerendered `/missing` page. The page
 * still calls `notFound()` as a fallback (soft 404 under Cache Components).
 * Navigation is blocking by design (`instant = false`); the data is cached.
 */
export const instant = false;

export async function generateStaticParams() {
  const { categories } = await getPrerenderDirectorySlugs();
  return withPlaceholder(categories).map((slug) => ({ slug }));
}

export async function generateMetadata({ params }: PageProps<"/[locale]/categories/[slug]">): Promise<Metadata> {
  const category = await getCategoryBySlug((await params).slug);
  if (!category) return {};
  return {
    title: category.name,
    description: category.description ?? undefined,
    alternates: { canonical: `/categories/${category.slug}` },
  };
}

export default async function CategoryPage({ params }: PageProps<"/[locale]/categories/[slug]">) {
  const { locale: rawLocale, slug } = await params;
  const locale = asLocale(rawLocale);
  setRequestLocale(locale);
  const category = await getCategoryBySlug(slug);
  if (!category) notFound();

  const t = await getTranslations({ locale, namespace: "Categories" });
  const tCommon = await getTranslations({ locale, namespace: "Common" });
  const browseQuery = category.parent ? { category: category.parent.slug, subcategory: category.slug } : { category: category.slug };

  return (
    <>
      <PageHeader title={category.name} description={category.description ?? undefined}>
        <nav aria-label="Breadcrumb" className="mb-3 text-sm text-muted-foreground">
          <ol className="flex flex-wrap gap-1">
            <li>
              <Link href="/categories" className="hover:underline">
                {t("title")}
              </Link>
            </li>
            {category.parent ? (
              <>
                <li aria-hidden="true">/</li>
                <li>
                  <Link href={`/categories/${category.parent.slug}`} className="hover:underline">
                    {category.parent.name}
                  </Link>
                </li>
              </>
            ) : null}
          </ol>
        </nav>
      </PageHeader>
      <div className="container-page">
        <div className="flex flex-wrap items-center gap-4 pt-8">
          <p className="text-sm text-muted-foreground">{tCommon("datasetsCount", { count: category.datasetCount })}</p>
          {category.datasetCount > 0 ? (
            <Link href={{ pathname: "/datasets", query: browseQuery }} className={buttonVariants({ variant: "outline", size: "lg" })}>
              {t("browseDatasets", { name: category.name })}
              <ArrowRight aria-hidden="true" />
            </Link>
          ) : null}
        </div>

        {category.children.length > 0 ? (
          <Section id="subcategories" title={t("subcategories")}>
            <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {category.children.map((child) => (
                <li key={child.slug}>
                  <Link
                    href={`/categories/${child.slug}`}
                    className="flex flex-col rounded-xl border bg-card p-4 hover:border-primary/40 hover:bg-accent/40"
                  >
                    <span className="font-medium">{child.name}</span>
                    <span className="mt-1 text-xs text-muted-foreground">{tCommon("datasetsCount", { count: child.datasetCount })}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </Section>
        ) : null}

        <Section id="datasets" title={t("datasetsHeading")}>
          {category.recent.length > 0 ? <DatasetGrid datasets={category.recent} /> : <EmptyState>{t("empty")}</EmptyState>}
        </Section>
      </div>
    </>
  );
}
