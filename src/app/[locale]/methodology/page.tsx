import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";
import { asLocale } from "@/i18n/routing";
import { ContentPageView } from "@/components/content/content-page";
import { loadContentPage } from "@/server/modules/content/pages";

export async function generateMetadata({ params }: PageProps<"/[locale]/methodology">): Promise<Metadata> {
  const page = await loadContentPage(asLocale((await params).locale), "methodology");
  return page ? { title: page.title, description: page.summary ?? undefined, alternates: { canonical: "/methodology" } } : {};
}

export default async function Page({ params }: PageProps<"/[locale]/methodology">) {
  const locale = asLocale((await params).locale);
  setRequestLocale(locale);
  const page = await loadContentPage(locale, "methodology");
  if (!page) notFound();
  return <ContentPageView page={page} />;
}
