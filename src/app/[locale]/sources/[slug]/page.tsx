import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getFormatter, getTranslations, setRequestLocale } from "next-intl/server";
import { ExternalLink } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { asLocale } from "@/i18n/routing";
import { DatasetList } from "@/components/catalogue/dataset-card";
import { EmptyState } from "@/components/catalogue/empty-state";
import { PageHeader, Section } from "@/components/catalogue/section";
import { formatTemporal } from "@/lib/format";
import { getPrerenderDirectorySlugs, getSourceBySlug, withPlaceholder } from "@/server/modules/catalogue/queries";

/**
 * Unknown or archived records get a real HTTP 404 from `src/proxy.ts`, which
 * checks existence and rewrites to the prerendered `/missing` page. The page
 * still calls `notFound()` as a fallback (soft 404 under Cache Components).
 * Navigation is blocking by design (`instant = false`); the data is cached.
 */
export const instant = false;

export async function generateStaticParams() {
  const { sources } = await getPrerenderDirectorySlugs();
  return withPlaceholder(sources).map((slug) => ({ slug }));
}

export async function generateMetadata({ params }: PageProps<"/[locale]/sources/[slug]">): Promise<Metadata> {
  const source = await getSourceBySlug((await params).slug);
  if (!source) return {};
  return {
    title: source.acronym ? `${source.name} (${source.acronym})` : source.name,
    description: source.description ?? undefined,
    alternates: { canonical: `/sources/${source.slug}` },
  };
}

export default async function SourcePage({ params }: PageProps<"/[locale]/sources/[slug]">) {
  const { locale: rawLocale, slug } = await params;
  const locale = asLocale(rawLocale);
  setRequestLocale(locale);
  const source = await getSourceBySlug(slug);
  if (!source) notFound();

  const t = await getTranslations({ locale, namespace: "Sources" });
  const tCommon = await getTranslations({ locale, namespace: "Common" });
  const tEnums = await getTranslations({ locale, namespace: "Enums" });
  const format = await getFormatter({ locale });
  const contact = [
    source.contactEmail && { label: t("email"), value: source.contactEmail, href: `mailto:${source.contactEmail}` },
    source.contactPhone && { label: t("phone"), value: source.contactPhone, href: `tel:${source.contactPhone.replace(/\s+/g, "")}` },
    source.address && { label: t("address"), value: source.address },
  ].filter(Boolean) as { label: string; value: string; href?: string }[];

  return (
    <>
      <PageHeader title={source.acronym ? `${source.name} (${source.acronym})` : source.name} description={source.description ?? undefined}>
        <nav aria-label="Breadcrumb" className="mb-3 text-sm text-muted-foreground">
          <Link href="/sources" className="hover:underline">
            {t("title")}
          </Link>
        </nav>
      </PageHeader>
      <div className="container-page grid gap-10 py-8 lg:grid-cols-[1fr_18rem]">
        <div className="min-w-0">
          <Section id="publications" title={t("publicationsHeading")} className="pt-0">
            {source.publications.length === 0 ? (
              <EmptyState>{t("publicationsNone")}</EmptyState>
            ) : (
              <ul className="divide-y rounded-md border">
                {source.publications.map((p) => {
                  const coverage = formatTemporal(p.temporalStart, p.temporalEnd, locale);
                  return (
                    <li key={p.id} className="p-4">
                      <a
                        href={p.url}
                        target="_blank"
                        rel="noopener noreferrer nofollow"
                        className="font-medium text-primary hover:underline"
                      >
                        {p.title}
                        <span className="sr-only"> {tCommon("externalLinkHint")}</span>
                      </a>
                      <p className="mt-1 flex flex-wrap gap-x-3 text-xs text-muted-foreground">
                        <span>{tEnums(`PublicationType.${p.publicationType}`)}</span>
                        {p.publicationYear ? (
                          <span>
                            {t("publication.year")}: {p.publicationYear}
                          </span>
                        ) : null}
                        {p.documentFormat ? (
                          <span>
                            {t("publication.format")}: {p.documentFormat}
                          </span>
                        ) : null}
                        {coverage ? (
                          <span>
                            {t("publication.coverage")}: {coverage}
                          </span>
                        ) : null}
                      </p>
                    </li>
                  );
                })}
              </ul>
            )}
          </Section>
          <Section id="datasets" title={t("datasetsHeading")}>
            {source.datasets.length > 0 ? <DatasetList datasets={source.datasets} /> : <EmptyState>{t("datasetsNone")}</EmptyState>}
          </Section>
        </div>

        <aside className="space-y-4">
          <section aria-labelledby="about-source" className="rounded-md border bg-card p-4 text-sm">
            <h2 id="about-source" className="sr-only">
              {t("contact")}
            </h2>
            <dl className="space-y-3">
              <div>
                <dt className="text-muted-foreground">{t("type")}</dt>
                <dd>{tEnums(`InstitutionType.${source.institutionType}`)}</dd>
              </div>
              {source.website ? (
                <div>
                  <dt className="text-muted-foreground">{t("website")}</dt>
                  <dd>
                    <a
                      href={source.website}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 break-all text-primary hover:underline"
                    >
                      {new URL(source.website).hostname}
                      <ExternalLink className="size-3" aria-hidden="true" />
                      <span className="sr-only">{tCommon("externalLinkHint")}</span>
                    </a>
                  </dd>
                </div>
              ) : null}
              {contact.map((c) => (
                <div key={c.label}>
                  <dt className="text-muted-foreground">{c.label}</dt>
                  <dd>
                    {c.href ? (
                      <a href={c.href} className="text-primary hover:underline">
                        {c.value}
                      </a>
                    ) : (
                      c.value
                    )}
                  </dd>
                </div>
              ))}
              {source.categories.length > 0 ? (
                <div>
                  <dt className="text-muted-foreground">{t("subjects")}</dt>
                  <dd className="mt-1 flex flex-wrap gap-1">
                    {source.categories.map((c) => (
                      <Link
                        key={c.slug}
                        href={`/categories/${c.slug}`}
                        className="rounded-sm border px-1.5 py-0.5 text-xs hover:border-primary hover:text-primary"
                      >
                        {c.name}
                      </Link>
                    ))}
                  </dd>
                </div>
              ) : null}
            </dl>
            <p className="mt-4 text-xs text-muted-foreground">
              {source.lastReviewedAt
                ? t("lastReviewed", { date: format.dateTime(source.lastReviewedAt, { dateStyle: "medium" }) })
                : t("notReviewed")}
            </p>
          </section>
          <p className="text-xs text-muted-foreground">{t("attributionNote")}</p>
        </aside>
      </div>
    </>
  );
}
