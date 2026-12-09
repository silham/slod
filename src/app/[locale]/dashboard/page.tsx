import { Suspense } from "react";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { asLocale, type Locale } from "@/i18n/routing";
import { EmptyState } from "@/components/catalogue/empty-state";
import { getPathname } from "@/i18n/navigation";
import { requirePageAccess } from "@/server/authz";
import { db } from "@/server/db";

export async function generateMetadata({ params }: PageProps<"/[locale]/dashboard">): Promise<Metadata> {
  const t = await getTranslations({ locale: asLocale((await params).locale), namespace: "Dashboard" });
  return { title: t("title"), robots: { index: false, follow: false } };
}

export default async function DashboardPage({ params }: PageProps<"/[locale]/dashboard">) {
  const locale = asLocale((await params).locale);
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "Dashboard" });
  return (
    <div className="container-page py-10">
      <h1 className="text-3xl font-semibold tracking-tight">{t("title")}</h1>
      <Suspense fallback={<div className="mt-6 h-40 animate-pulse rounded-xl bg-muted" aria-hidden="true" />}>
        <DashboardBody locale={locale} />
      </Suspense>
    </div>
  );
}

async function DashboardBody({ locale }: { locale: Locale }) {
  // Session-dependent: rendered per request inside Suspense; access enforced on the server.
  const actor = await requirePageAccess("dashboard.view", {
    returnTo: getPathname({ href: "/dashboard", locale }),
    locale,
  });
  const t = await getTranslations({ locale, namespace: "Dashboard" });
  const user = await db.user.findUnique({
    where: { id: actor.userId },
    select: { name: true, profile: { select: { username: true, isPublic: true } } },
  });
  const roleKey = actor.role === "visitor" ? "contributor" : actor.role;

  return (
    <div className="mt-6 space-y-8">
      <div>
        <p className="text-lg">{t("welcome", { name: user?.name ?? "" })}</p>
        <p className="mt-1 text-sm text-muted-foreground">{t("role", { role: t(`roles.${roleKey}`) })}</p>
        {user?.profile?.isPublic ? (
          <Link href={`/contributors/${user.profile.username}`} className="mt-2 inline-block text-sm text-primary hover:underline">
            {t("profileLink")}
          </Link>
        ) : null}
      </div>
      {!actor.emailVerified ? (
        <p role="note" className="rounded-lg bg-warning-surface p-4 text-sm text-warning">
          {t("emailUnverified")}
        </p>
      ) : null}
      <section aria-labelledby="submissions-heading">
        <h2 id="submissions-heading" className="text-xl font-semibold">
          {t("submissionsHeading")}
        </h2>
        <EmptyState className="mt-4">{t("submissionsSoon")}</EmptyState>
      </section>
    </div>
  );
}
