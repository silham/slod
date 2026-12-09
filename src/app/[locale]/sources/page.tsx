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
      <div className="container-page py-10">
        <p className="mb-6 text-sm text-muted-foreground">{t("attributionNote")}</p>
        {sources.length === 0 ? (
          <EmptyState>{t("empty")}</EmptyState>
        ) : (
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {sources.map((s) => (
              <li key={s.slug} className="flex flex-col rounded-xl border bg-card p-5">
                <p className="text-xs text-muted-foreground">{tEnums(`InstitutionType.${s.institutionType}`)}</p>
                <h2 className="mt-1 font-semibold">
                  <Link href={`/sources/${s.slug}`} className="hover:underline">
                    {s.name}
                    {s.acronym ? ` (${s.acronym})` : ""}
                  </Link>
                </h2>
                {s.description ? <p className="mt-2 line-clamp-3 text-sm text-muted-foreground">{s.description}</p> : null}
                <p className="mt-auto pt-4 text-xs text-muted-foreground">
                  {tCommon("datasetsCount", { count: s.datasetCount })} · {tCommon("publicationsCount", { count: s.publicationCount })}
                </p>
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  );
}
