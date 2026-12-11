import { Suspense } from "react";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { getPathname, Link } from "@/i18n/navigation";
import { asLocale, type Locale } from "@/i18n/routing";
import { buttonVariants } from "@/components/ui/button";
import { SubmissionList } from "@/components/dashboard/submission-list";
import { requirePageAccess } from "@/server/authz";
import { db } from "@/server/db";
import { getOwnWorkspaceCounts, listOwnSubmissions } from "@/server/modules/contributions/service";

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
      <h1 className="heading-serif text-3xl">{t("title")}</h1>
      <Suspense fallback={<div className="mt-6 h-40 animate-pulse rounded-md bg-muted" aria-hidden="true" />}>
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
  const [user, submissions, counts] = await Promise.all([
    db.user.findUnique({
      where: { id: actor.userId },
      select: {
        name: true,
        profile: { select: { username: true, displayName: true, isPublic: true, affiliationText: true, affiliationVerifiedAt: true } },
      },
    }),
    listOwnSubmissions(actor),
    getOwnWorkspaceCounts(actor),
  ]);
  const roleKey = actor.role === "visitor" ? "contributor" : actor.role;
  const attention = submissions.filter((s) => s.status === "NEEDS_CHANGES" || s.status === "DRAFT");
  const inReview = submissions.filter((s) => s.status === "SUBMITTED" || s.status === "UNDER_REVIEW");
  const profile = user?.profile ?? null;

  const summary = [
    { key: "published", value: counts.published, href: "#published" },
    { key: "inReview", value: counts.inReview, href: "#in-review" },
    { key: "needsChanges", value: counts.needsChanges, href: "#attention" },
    { key: "drafts", value: counts.drafts, href: "#attention" },
  ] as const;

  return (
    <div className="mt-4 space-y-10">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <div>
          <p className="text-lg">{t("welcome", { name: user?.name ?? "" })}</p>
          <p className="mt-0.5 text-sm text-muted-foreground">{t("role", { role: t(`roles.${roleKey}`) })}</p>
        </div>
        <Link href="/submit" className={buttonVariants()}>
          {t("newSubmission")}
        </Link>
      </div>

      {!actor.emailVerified ? (
        <p role="note" className="rounded-md border border-warning/30 bg-warning-surface p-4 text-sm text-warning">
          {t("emailUnverified")}
        </p>
      ) : null}

      <section aria-label={t("workspace.summaryLabel")} className="overflow-hidden rounded-md border bg-card">
        <dl className="-mr-px -mb-px grid grid-cols-2 sm:grid-cols-4">
          {summary.map((item) => (
            <div key={item.key} className="border-r border-b px-4 py-3">
              <dt className="text-xs text-muted-foreground">{t(`workspace.${item.key}`)}</dt>
              <dd className="mt-1 font-mono text-2xl tabular-nums">
                <a href={item.href} className="hover:text-primary hover:underline">
                  {item.value}
                </a>
              </dd>
            </div>
          ))}
        </dl>
      </section>

      <div className="grid gap-10 lg:grid-cols-[1fr_18rem]">
        <div className="min-w-0 space-y-10">
          <WorkspaceSection id="attention" title={t("workspace.attentionHeading")}>
            <SubmissionList rows={attention} locale={locale} empty={t("workspace.attentionEmpty")} />
          </WorkspaceSection>
          <WorkspaceSection id="in-review" title={t("workspace.reviewHeading")}>
            <SubmissionList rows={inReview} locale={locale} empty={t("workspace.reviewEmpty")} />
          </WorkspaceSection>
          <WorkspaceSection id="published" title={t("workspace.publishedHeading")}>
            <p className="text-sm text-muted-foreground">{t("workspace.publishedBody", { count: counts.published })}</p>
            <p className="mt-3 flex flex-wrap gap-x-6 gap-y-2 text-sm font-medium">
              {counts.published > 0 ? (
                <Link href="/dashboard/datasets" className="text-primary hover:underline">
                  {t("workspace.publishedLink")}
                </Link>
              ) : null}
              <Link href="/dashboard/submissions" className="text-primary hover:underline">
                {t("workspace.allSubmissions")}
              </Link>
            </p>
          </WorkspaceSection>
        </div>

        <aside>
          <section aria-labelledby="profile-heading" className="rounded-md border bg-card p-4 text-sm">
            <h2 id="profile-heading" className="font-semibold">
              {t("workspace.profileHeading")}
            </h2>
            {profile ? (
              <dl className="mt-3 space-y-3">
                <div>
                  <dt className="sr-only">{t("workspace.profileHeading")}</dt>
                  <dd className="font-medium">{profile.displayName}</dd>
                  <dd className="meta">@{profile.username}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">{t("workspace.affiliation")}</dt>
                  <dd className="mt-0.5">
                    {profile.affiliationText ? (
                      <>
                        {profile.affiliationText}{" "}
                        <span className="text-xs text-muted-foreground">
                          ({profile.affiliationVerifiedAt ? t("workspace.affiliationVerified") : t("workspace.affiliationUnverified")})
                        </span>
                      </>
                    ) : (
                      <span className="text-muted-foreground">{t("workspace.noAffiliation")}</span>
                    )}
                  </dd>
                </div>
              </dl>
            ) : null}
            <ul className="mt-4 space-y-1 border-t pt-3">
              <li>
                {profile?.isPublic ? (
                  <Link href={`/contributors/${profile.username}`} className="text-primary hover:underline">
                    {t("profileLink")}
                  </Link>
                ) : (
                  <span className="text-muted-foreground">{t("workspace.profilePrivate")}</span>
                )}
              </li>
              <li>
                <Link href="/dashboard/profile" className="text-primary hover:underline">
                  {t("workspace.editProfile")}
                </Link>
              </li>
            </ul>
          </section>
        </aside>
      </div>
    </div>
  );
}

function WorkspaceSection({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-heading`} className="scroll-mt-6">
      <h2 id={`${id}-heading`} className="heading-serif mb-3 border-b pb-2 text-xl">
        {title}
      </h2>
      {children}
    </section>
  );
}
