import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link, getPathname } from "@/i18n/navigation";
import { asLocale } from "@/i18n/routing";
import { SignUpForm } from "@/components/auth/sign-up-form";
import { enabledProviders } from "@/server/auth/providers";
import { turnstileSiteKey } from "@/server/lib/turnstile";

export async function generateMetadata({ params }: PageProps<"/[locale]/sign-up">): Promise<Metadata> {
  const t = await getTranslations({ locale: asLocale((await params).locale), namespace: "Auth" });
  return { title: t("signUpTitle"), robots: { index: false } };
}

export default async function SignUpPage({ params }: PageProps<"/[locale]/sign-up">) {
  const locale = asLocale((await params).locale);
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "Auth" });
  return (
    <div className="container-page flex justify-center py-12">
      <div className="w-full max-w-sm">
        <h1 className="heading-serif text-2xl">{t("signUpTitle")}</h1>
        <p className="mt-2 text-sm text-muted-foreground">{t("signUpDescription")}</p>
        <div className="mt-8">
          <SignUpForm
            providers={enabledProviders()}
            callbackURL={getPathname({ href: "/dashboard", locale })}
            turnstileSiteKey={turnstileSiteKey()}
          />
        </div>
        <p className="mt-8 text-sm text-muted-foreground">
          {t("haveAccount")}{" "}
          <Link href="/sign-in" className="font-medium text-primary hover:underline">
            {t("signIn")}
          </Link>
        </p>
      </div>
    </div>
  );
}
