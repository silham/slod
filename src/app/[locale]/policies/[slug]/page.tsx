import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { asLocale, type Locale } from "@/i18n/routing";
import { ContentPageView } from "@/components/content/content-page";
import { POLICY_SLUGS, isPolicySlug, loadContentPage } from "@/server/modules/content/pages";

/** Unknown policy slugs get a real 404 from src/proxy.ts; notFound() here is the fallback. */
export const instant = false;

/** Policies that are final and so are shown without the working-draft notice. */
const FINAL_POLICIES = new Set<string>(["privacy", "terms"]);

export function generateStaticParams() {
  return POLICY_SLUGS.map((slug) => ({ slug }));
}

export async function generateMetadata({ params }: PageProps<"/[locale]/policies/[slug]">): Promise<Metadata> {
  const { locale, slug } = await params;
  if (!isPolicySlug(slug)) return {};
  const page = await loadContentPage(asLocale(locale), `policies/${slug}`);
  return page ? { title: page.title, description: page.summary ?? undefined, alternates: { canonical: `/policies/${slug}` } } : {};
}

export default async function PolicyPage({ params }: PageProps<"/[locale]/policies/[slug]">) {
  const { locale: rawLocale, slug } = await params;
  const locale = asLocale(rawLocale);
  setRequestLocale(locale);
  if (!isPolicySlug(slug)) notFound();
  const page = await loadContentPage(locale, `policies/${slug}`);
  if (!page) notFound();

  const t = await getTranslations({ locale, namespace: "Pages.policy" });
  return (
    <ContentPageView
      page={page}
      notice={FINAL_POLICIES.has(slug) ? undefined : t("draftNotice")}
      breadcrumb={<p className="mb-3 text-sm text-muted-foreground">{t("breadcrumb")}</p>}
      aside={<OtherPolicies locale={locale} current={slug} heading={t("otherPolicies")} />}
    />
  );
}

async function OtherPolicies({ locale, current, heading }: { locale: Locale; current: string; heading: string }) {
  const pages = await Promise.all(
    POLICY_SLUGS.filter((s) => s !== current).map(async (slug) => ({ slug, page: await loadContentPage(locale, `policies/${slug}`) })),
  );
  return (
    <nav aria-labelledby="other-policies" className="border-l-2 pl-4 lg:sticky lg:top-6">
      <h2 id="other-policies" className="text-sm font-semibold">
        {heading}
      </h2>
      <ul className="mt-2 space-y-1 text-sm">
        {pages.map(({ slug, page }) =>
          page ? (
            <li key={slug}>
              <Link
                href={`/policies/${slug}`}
                className="block rounded px-2 py-1 text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                {page.title}
              </Link>
            </li>
          ) : null,
        )}
      </ul>
    </nav>
  );
}
