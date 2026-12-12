import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { asLocale } from "@/i18n/routing";
import { ContentPageView } from "@/components/content/content-page";
import { loadContentPage } from "@/server/modules/content/pages";
import { EndpointReference } from "@/components/content/endpoint-reference";
import { siteUrl } from "@/lib/site";
import { API_BASE } from "@/server/api/http";

export async function generateMetadata({ params }: PageProps<"/[locale]/developers">): Promise<Metadata> {
  const page = await loadContentPage(asLocale((await params).locale), "developers");
  return page ? { title: page.title, description: page.summary ?? undefined, alternates: { canonical: "/developers" } } : {};
}

export default async function Page({ params }: PageProps<"/[locale]/developers">) {
  const locale = asLocale((await params).locale);
  setRequestLocale(locale);
  const page = await loadContentPage(locale, "developers");
  if (!page) notFound();
  const t = await getTranslations({ locale, namespace: "Pages.developers" });
  return (
    <>
      {/* Examples in the Markdown use {{origin}} so they show this deployment's own address. */}
      <ContentPageView page={{ ...page, body: page.body.replaceAll("{{origin}}", siteUrl()) }} />
      <EndpointReference
        labels={{
          endpoints: t("endpoints"),
          catalogueEndpoints: t("catalogueEndpoints"),
          submissionEndpoints: t("submissionEndpoints"),
          authRequired: t("authRequired"),
          pathParameters: t("pathParameters"),
          requestBody: t("requestBody"),
          parameters: t("parameters"),
          required: t("required"),
          noParameters: t("noParameters"),
          responses: t("responses"),
          openapi: t("openapi"),
          openapiHint: t("openapiHint"),
        }}
        intro={t("endpointsIntro", { base: `${siteUrl()}${API_BASE}` })}
      />
    </>
  );
}
