import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { asLocale } from "@/i18n/routing";
import { EmptyState } from "@/components/catalogue/empty-state";
import { PageHeader } from "@/components/catalogue/section";
import { ContributorAvatar } from "@/components/catalogue/contributor-avatar";
import { listContributors } from "@/server/modules/catalogue/queries";

export async function generateMetadata({ params }: PageProps<"/[locale]/contributors">): Promise<Metadata> {
  const t = await getTranslations({ locale: asLocale((await params).locale), namespace: "Contributors" });
  return { title: t("title"), description: t("description"), alternates: { canonical: "/contributors" } };
}

export default async function ContributorsPage({ params }: PageProps<"/[locale]/contributors">) {
  const locale = asLocale((await params).locale);
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "Contributors" });
  const tCommon = await getTranslations({ locale, namespace: "Common" });
  const contributors = await listContributors();

  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      <div className="container-page py-10">
        {contributors.length === 0 ? (
          <EmptyState>{t("empty")}</EmptyState>
        ) : (
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {contributors.map((c) => (
              <li key={c.username} className="flex gap-4 rounded-xl border bg-card p-5">
                <ContributorAvatar name={c.displayName} image={c.image} />
                <div className="min-w-0">
                  <h2 className="font-semibold">
                    <Link href={`/contributors/${c.username}`} className="hover:underline">
                      {c.displayName}
                    </Link>
                  </h2>
                  {c.affiliationText ? (
                    <p className="text-sm text-muted-foreground">
                      {c.affiliationText}{" "}
                      <span className="text-xs">({c.affiliationVerifiedAt ? t("affiliationVerified") : t("affiliationUnverified")})</span>
                    </p>
                  ) : null}
                  <p className="mt-2 text-xs text-muted-foreground">{tCommon("datasetsCount", { count: c.datasetCount })}</p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  );
}
