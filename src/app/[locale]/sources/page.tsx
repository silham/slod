import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { asLocale } from "@/i18n/routing";
import { EmptyState } from "@/components/catalogue/empty-state";
import { PageHeader } from "@/components/catalogue/section";
import { listSources } from "@/server/modules/catalogue/queries";

export async function generateMetadata({ params }: PageProps<"/[locale]/sources">): Promise<Metadata> {
  const t = await getTranslations({ locale: asLocale((await params).locale), namespace: "Sources" });
  return { title: t("title"), description: t("description"), alternates: { canonical: "/sources" } };
}

export default async function SourcesPage({ params }: PageProps<"/[locale]/sources">) {
  const locale = asLocale((await params).locale);
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "Sources" });
  const tCommon = await getTranslations({ locale, namespace: "Common" });
  const tEnums = await getTranslations({ locale, namespace: "Enums" });
  const sources = await listSources();

  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      <div className="container-page py-8">
        <p className="mb-6 text-sm text-muted-foreground">{t("attributionNote")}</p>
        {sources.length === 0 ? (
          <EmptyState>{t("empty")}</EmptyState>
        ) : (
          <ul className="divide-y border-y">
            {sources.map((s) => (
              <li key={s.slug} className="grid gap-x-8 gap-y-1 py-5 md:grid-cols-[1fr_auto]">
                <div className="min-w-0">
                  <h2 className="heading-serif text-lg">
                    <Link href={`/sources/${s.slug}`} className="hover:text-primary hover:underline">
                      {s.name}
                      {s.acronym ? ` (${s.acronym})` : ""}
                    </Link>
                  </h2>
                  <p className="text-xs text-muted-foreground">{tEnums(`InstitutionType.${s.institutionType}`)}</p>
                  {s.description ? <p className="mt-2 line-clamp-2 max-w-3xl text-sm text-muted-foreground">{s.description}</p> : null}
                </div>
                <p className="meta md:text-right">
                  {tCommon("datasetsCount", { count: s.datasetCount })}
                  <br className="hidden md:block" />
                  <span className="md:hidden"> · </span>
                  {tCommon("publicationsCount", { count: s.publicationCount })}
                </p>
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  );
}
