import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";
import { asLocale } from "@/i18n/routing";
import { ContentPageView } from "@/components/content/content-page";
import { loadContentPage } from "@/server/modules/content/pages";

export async function generateMetadata({ params }: PageProps<"/[locale]/about">): Promise<Metadata> {
  const page = await loadContentPage(asLocale((await params).locale), "about");
  return page ? { title: page.title, description: page.summary ?? undefined, alternates: { canonical: "/about" } } : {};
}

export default async function Page({ params }: PageProps<"/[locale]/about">) {
  const locale = asLocale((await params).locale);
  setRequestLocale(locale);
  const page = await loadContentPage(locale, "about");
  if (!page) notFound();
  return <ContentPageView page={page} />;
}
