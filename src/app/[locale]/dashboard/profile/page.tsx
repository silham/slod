import { Suspense } from "react";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { getPathname } from "@/i18n/navigation";
import { asLocale, type Locale } from "@/i18n/routing";
import { EmptyState } from "@/components/catalogue/empty-state";
import { ProfileForm } from "@/components/dashboard/profile-form";
import { requirePageAccess } from "@/server/authz";
import { getOwnProfile } from "@/server/modules/contributors/profile";

export async function generateMetadata({ params }: PageProps<"/[locale]/dashboard/profile">): Promise<Metadata> {
  const t = await getTranslations({ locale: asLocale((await params).locale), namespace: "Dashboard.profile" });
  return { title: t("title"), robots: { index: false, follow: false } };
}

export default async function ProfilePage({ params }: PageProps<"/[locale]/dashboard/profile">) {
  const locale = asLocale((await params).locale);
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "Dashboard.profile" });
  return (
    <>
      <h1 className="text-3xl font-semibold tracking-tight">{t("title")}</h1>
      <p className="mt-2 max-w-2xl text-muted-foreground">{t("intro")}</p>
      <Suspense fallback={<div className="mt-6 h-96 animate-pulse rounded-xl bg-muted" aria-hidden="true" />}>
        <Body locale={locale} />
      </Suspense>
    </>
  );
}

async function Body({ locale }: { locale: Locale }) {
  const actor = await requirePageAccess("dashboard.view", { returnTo: getPathname({ href: "/dashboard/profile", locale }), locale });
  const t = await getTranslations({ locale, namespace: "Dashboard" });
  const profile = await getOwnProfile(actor);
  if (!profile) {
    return <EmptyState className="mt-6">{actor.emailVerified ? t("profile.noProfile") : t("emailUnverified")}</EmptyState>;
  }
  return (
    <div className="mt-6 space-y-6">
      <p className="text-sm text-muted-foreground">{t("profile.username", { username: profile.username })}</p>
      <ProfileForm
        values={{
          displayName: profile.displayName,
          bio: profile.bio ?? "",
          affiliationText: profile.affiliationText ?? "",
          affiliationVerified: profile.affiliationVerifiedAt !== null,
          website: profile.website ?? "",
          githubUsername: profile.githubUsername ?? "",
          huggingfaceUsername: profile.huggingfaceUsername ?? "",
          isPublic: profile.isPublic,
        }}
      />
    </div>
  );
}
