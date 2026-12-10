import { Suspense } from "react";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { getPathname, Link } from "@/i18n/navigation";
import { asLocale, type Locale } from "@/i18n/routing";
import { buttonVariants } from "@/components/ui/button";
import { SubmissionList } from "@/components/dashboard/submission-list";
import { requirePageAccess } from "@/server/authz";
import { db } from "@/server/db";
import { listOwnSubmissions } from "@/server/modules/contributions/service";

const RECENT = 5;

export async function generateMetadata({ params }: PageProps<"/[locale]/dashboard">): Promise<Metadata> {
  const t = await getTranslations({ locale: asLocale((await params).locale), namespace: "Dashboard" });
  return { title: t("title"), robots: { index: false, follow: false } };
}

export default async function DashboardPage({ params }: PageProps<"/[locale]/dashboard">) {
  const locale = asLocale((await params).locale);
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "Dashboard" });
  return (
    <>
      <h1 className="text-3xl font-semibold tracking-tight">{t("title")}</h1>
      <Suspense fallback={<div className="mt-6 h-40 animate-pulse rounded-xl bg-muted" aria-hidden="true" />}>
        <DashboardBody locale={locale} />
      </Suspense>
    </>
  );
}

async function DashboardBody({ locale }: { locale: Locale }) {
  // Session-dependent: rendered per request inside Suspense; access enforced on the server.
  const actor = await requirePageAccess("dashboard.view", {
    returnTo: getPathname({ href: "/dashboard", locale }),
    locale,
  });
  const t = await getTranslations({ locale, namespace: "Dashboard" });
  const [user, submissions] = await Promise.all([
    db.user.findUnique({
      where: { id: actor.userId },
      select: { name: true, profile: { select: { username: true, isPublic: true } } },
    }),
    listOwnSubmissions(actor),
  ]);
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
      <section aria-labelledby="submissions-heading" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="submissions-heading" className="text-xl font-semibold">
            {t("submissionsHeading")}
          </h2>
          <Link href="/submit" className={buttonVariants()}>
            {t("newSubmission")}
          </Link>
        </div>
        <SubmissionList rows={submissions.slice(0, RECENT)} locale={locale} />
        {submissions.length > RECENT ? (
          <Link href="/dashboard/submissions" className="inline-block text-sm text-primary hover:underline">
            {t("nav.submissions")}
          </Link>
        ) : null}
      </section>
    </div>
  );
}
