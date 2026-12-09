import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { ArrowRight, Building2, Link2, Upload } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { asLocale } from "@/i18n/routing";
import { buttonVariants } from "@/components/ui/button";
import { PageHeader, Section } from "@/components/catalogue/section";

export async function generateMetadata({ params }: PageProps<"/[locale]/contribute">): Promise<Metadata> {
  const t = await getTranslations({ locale: asLocale((await params).locale), namespace: "Contribute" });
  return { title: t("title"), description: t("description"), alternates: { canonical: "/contribute" } };
}

const WAYS = [
  { key: "repository", icon: Link2 },
  { key: "upload", icon: Upload },
  { key: "source", icon: Building2 },
] as const;
const NEEDS = ["title", "source", "license", "methodology", "dictionary"] as const;

export default async function ContributePage({ params }: PageProps<"/[locale]/contribute">) {
  const locale = asLocale((await params).locale);
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "Contribute" });
  const tFooter = await getTranslations({ locale, namespace: "Footer" });

  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      <div className="container-page">
        <p className="max-w-3xl pt-10 text-lg">{t("intro")}</p>

        <Section id="ways" title={t("waysHeading")}>
          <ul className="grid gap-4 md:grid-cols-3">
            {WAYS.map(({ key, icon: Icon }) => (
              <li key={key} className="rounded-xl border bg-card p-5">
                <Icon className="size-6 text-primary" aria-hidden="true" />
                <h3 className="mt-3 font-semibold">{t(`ways.${key}.title`)}</h3>
                <p className="mt-2 text-sm text-muted-foreground">{t(`ways.${key}.body`)}</p>
              </li>
            ))}
          </ul>
        </Section>

        <div className="grid gap-x-10 md:grid-cols-2">
          <Section id="need" title={t("needHeading")}>
            <ul className="list-disc space-y-2 pl-6">
              {NEEDS.map((key) => (
                <li key={key}>{t(`need.${key}`)}</li>
              ))}
            </ul>
          </Section>
          <Section id="review" title={t("reviewHeading")}>
            <p>{t("review")}</p>
            <ul className="mt-4 space-y-1 text-sm">
              <li>
                <Link href="/policies/submission-guidelines" className="text-primary hover:underline">
                  {tFooter("submissionGuidelines")}
                </Link>
              </li>
              <li>
                <Link href="/policies/contributor-guidelines" className="text-primary hover:underline">
                  {tFooter("contributorGuidelines")}
                </Link>
              </li>
              <li>
                <Link href="/policies/review" className="text-primary hover:underline">
                  {tFooter("reviewPolicy")}
                </Link>
              </li>
            </ul>
          </Section>
        </div>

        <section aria-labelledby="cta-heading" className="my-10 rounded-2xl border bg-card p-8 text-center">
          <h2 id="cta-heading" className="text-xl font-semibold">
            {t("cta")}
          </h2>
          <p className="mx-auto mt-2 max-w-xl text-sm text-muted-foreground">{t("comingSoon")}</p>
          <Link href="/sign-up" className={`${buttonVariants({ size: "lg" })} mt-5`}>
            {t("ctaSignedOut")}
            <ArrowRight aria-hidden="true" />
          </Link>
        </section>
      </div>
    </>
  );
}
