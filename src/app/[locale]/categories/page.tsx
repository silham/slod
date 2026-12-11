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
      <div className="container-page py-8">
        <ul className="divide-y border-y">
          {categories.map((c) => (
            <li key={c.slug} className="grid gap-x-8 gap-y-1 py-5 md:grid-cols-[16rem_1fr_auto]">
              <h2 className="heading-serif text-lg">
                <Link href={`/categories/${c.slug}`} className="hover:text-primary hover:underline">
                  {c.name}
                </Link>
              </h2>
              <div className="min-w-0 text-sm">
                {c.description ? <p className="text-muted-foreground">{c.description}</p> : null}
                {c.children.length > 0 ? (
                  <p className="mt-2">
                    <span className="text-muted-foreground">{t("subcategories")}: </span>
                    {c.children.map((child, i) => (
                      <span key={child.slug}>
                        {i > 0 ? ", " : null}
                        <Link href={`/categories/${child.slug}`} className="text-primary hover:underline">
                          {child.name}
                        </Link>
                      </span>
                    ))}
                  </p>
                ) : null}
              </div>
              <p className="meta md:text-right">{tCommon("datasetsCount", { count: c.datasetCount })}</p>
            </li>
          ))}
        </ul>
      </div>
    </>
  );
}
