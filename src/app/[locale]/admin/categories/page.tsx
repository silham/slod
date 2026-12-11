import { Suspense } from "react";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { getPathname } from "@/i18n/navigation";
import { asLocale, type Locale } from "@/i18n/routing";
import { PageHeading, Skeleton } from "@/components/admin/admin-ui";
import { ImageField } from "@/components/images/image-field";
import { Badge } from "@/components/ui/badge";
import { storedImageSrc } from "@/lib/images";
import { requirePageAccess } from "@/server/authz";
import { listCategoryImages } from "@/server/modules/images/service";

export const instant = false;

export async function generateMetadata({ params }: PageProps<"/[locale]/admin/categories">): Promise<Metadata> {
  const t = await getTranslations({ locale: asLocale((await params).locale), namespace: "Admin.categories" });
  return { title: t("title"), robots: { index: false, follow: false } };
}

export default async function AdminCategoriesPage({ params }: PageProps<"/[locale]/admin/categories">) {
  const locale = asLocale((await params).locale);
  setRequestLocale(locale);
  return (
    <Suspense fallback={<Skeleton className="h-96" />}>
      <CategoryImages locale={locale} />
    </Suspense>
  );
}

async function CategoryImages({ locale }: { locale: Locale }) {
  const actor = await requirePageAccess("category.manage", { returnTo: getPathname({ href: "/admin/categories", locale }), locale });
  const categories = await listCategoryImages(actor);
  const t = await getTranslations({ locale, namespace: "Admin.categories" });

  return (
    <div className="space-y-6">
      <PageHeading title={t("title")} intro={t("intro")} />
      <ul className="divide-y border-y">
        {categories.map((c) => (
          <li key={c.id} className="space-y-3 py-5">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="heading-serif text-lg">{c.name}</h2>
              {!c.isActive ? <Badge variant="muted">{t("inactive")}</Badge> : null}
            </div>
            <ImageField
              target="category"
              id={c.id}
              name={c.name}
              src={c.imageKey ? storedImageSrc(c.imageKey) : null}
              isOwn={Boolean(c.imageKey)}
              note={t(c.imageKey ? "own" : "fallback")}
            />
          </li>
        ))}
      </ul>
    </div>
  );
}
