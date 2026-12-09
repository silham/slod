import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { asLocale } from "@/i18n/routing";
import { PageHeader } from "@/components/catalogue/section";
import { listCategories } from "@/server/modules/catalogue/queries";

export async function generateMetadata({ params }: PageProps<"/[locale]/categories">): Promise<Metadata> {
  const t = await getTranslations({ locale: asLocale((await params).locale), namespace: "Categories" });
  return { title: t("title"), description: t("description"), alternates: { canonical: "/categories" } };
}

export default async function CategoriesPage({ params }: PageProps<"/[locale]/categories">) {
  const locale = asLocale((await params).locale);
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "Categories" });
  const tCommon = await getTranslations({ locale, namespace: "Common" });
  const categories = await listCategories();

  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      <div className="container-page py-10">
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {categories.map((c) => (
            <li key={c.slug} className="flex flex-col rounded-xl border bg-card p-5">
              <h2 className="text-lg font-semibold">
                <Link href={`/categories/${c.slug}`} className="hover:underline">
                  {c.name}
                </Link>
              </h2>
              <p className="mt-1 text-sm text-muted-foreground">{tCommon("datasetsCount", { count: c.datasetCount })}</p>
              {c.description ? <p className="mt-3 text-sm">{c.description}</p> : null}
              {c.children.length > 0 ? (
                <div className="mt-4">
                  <h3 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">{t("subcategories")}</h3>
                  <ul className="mt-2 flex flex-wrap gap-2 text-sm">
                    {c.children.map((child) => (
                      <li key={child.slug}>
                        <Link href={`/categories/${child.slug}`} className="rounded-full border px-3 py-1 hover:bg-muted">
                          {child.name}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      </div>
    </>
  );
}
