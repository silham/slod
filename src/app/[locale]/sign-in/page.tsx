import { Suspense } from "react";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { asLocale } from "@/i18n/routing";
import { SignInForm } from "@/components/auth/sign-in-form";
import { enabledProviders } from "@/server/auth/providers";

export async function generateMetadata({ params }: PageProps<"/[locale]/sign-in">): Promise<Metadata> {
  const t = await getTranslations({ locale: asLocale((await params).locale), namespace: "Auth" });
  return { title: t("signInTitle"), robots: { index: false } };
}

export default async function SignInPage({ params }: PageProps<"/[locale]/sign-in">) {
  const locale = asLocale((await params).locale);
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "Auth" });
  return (
    <div className="container-page flex justify-center py-12">
      <div className="w-full max-w-sm">
        <h1 className="text-2xl font-semibold tracking-tight">{t("signInTitle")}</h1>
        <p className="mt-2 text-sm text-muted-foreground">{t("signInDescription")}</p>
        <div className="mt-8">
          <Suspense fallback={<div className="h-80" aria-hidden="true" />}>
            <SignInForm providers={enabledProviders()} />
          </Suspense>
        </div>
        <p className="mt-8 text-sm text-muted-foreground">
          {t("noAccount")}{" "}
          <Link href="/sign-up" className="font-medium text-primary hover:underline">
            {t("signUp")}
          </Link>
        </p>
      </div>
    </div>
  );
}
