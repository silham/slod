import { Suspense } from "react";
import type { Metadata } from "next";
import { getFormatter, getTranslations, setRequestLocale } from "next-intl/server";
import { getPathname, Link } from "@/i18n/navigation";
import { asLocale, type Locale } from "@/i18n/routing";
import { hasCode } from "@/i18n/codes";
import { buttonVariants } from "@/components/ui/button";
import { requirePageAccess } from "@/server/authz";
import { getAdminOverview } from "@/server/modules/administration/overview";

export async function generateMetadata({ params }: PageProps<"/[locale]/admin">): Promise<Metadata> {
  const t = await getTranslations({ locale: asLocale((await params).locale), namespace: "Admin.overview" });
  return { title: t("title"), robots: { index: false, follow: false } };
}

export default async function AdminOverviewPage({ params }: PageProps<"/[locale]/admin">) {
  const locale = asLocale((await params).locale);
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "Admin.overview" });
  return (
    <>
      <h1 className="text-3xl font-semibold tracking-tight">{t("title")}</h1>
      <p className="mt-2 text-muted-foreground">{t("intro")}</p>
      <Suspense fallback={<div className="mt-8 h-40 animate-pulse rounded-xl bg-muted" aria-hidden="true" />}>
        <Body locale={locale} />
      </Suspense>
    </>
  );
}

const COUNT_LINKS: Partial<Record<string, string>> = {
  openReviews: "/admin/submissions",
  needsChanges: "/admin/submissions?filter=needs_changes",
};

async function Body({ locale }: { locale: Locale }) {
  const actor = await requirePageAccess("submission.review", { returnTo: getPathname({ href: "/admin", locale }), locale });
  const overview = await getAdminOverview(actor);
  const t = await getTranslations({ locale, namespace: "Admin" });
  const format = await getFormatter({ locale });
  if (!overview) return null;
  const counts = Object.entries(overview.counts) as [keyof typeof overview.counts, number][];
  return (
    <div className="mt-8 space-y-10">
      <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {counts.map(([key, value]) => {
          const href = COUNT_LINKS[key];
          const label = t(`overview.counts.${key}`);
          return (
            <div key={key} className="relative rounded-xl border bg-card p-5 focus-within:ring-2 focus-within:ring-ring">
              <dt className="text-sm text-muted-foreground">
                {/* The link covers the whole card; dt/dd stay direct children of the group. */}
                {href ? (
                  <Link href={href} className="after:absolute after:inset-0 hover:underline focus-visible:outline-none">
                    {label}
                  </Link>
                ) : (
                  label
                )}
              </dt>
              <dd className="mt-1 text-3xl font-semibold tabular-nums">{format.number(value)}</dd>
            </div>
          );
        })}
      </dl>
      <Link href="/admin/submissions" className={buttonVariants()}>
        {t("overview.openQueue")}
      </Link>
      {overview.activity ? (
        <section aria-labelledby="activity-heading">
          <h2 id="activity-heading" className="text-lg font-semibold">
            {t("overview.activity")}
          </h2>
          {overview.activity.length === 0 ? (
            <p className="mt-3 text-sm text-muted-foreground">{t("overview.noActivity")}</p>
          ) : (
            <ul className="mt-3 divide-y rounded-xl border bg-card text-sm">
              {overview.activity.map((a) => (
                <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 p-3">
                  <span>
                    <span className="font-medium">
                      {hasCode(t, `audit.actions.${a.action}`) ? t(`audit.actions.${a.action}` as never) : a.action}
                    </span>
                    <span className="text-muted-foreground"> · {a.actor?.name ?? t("review.history.unknownActor")}</span>
                    {a.entityType === "submission" ? (
                      <>
                        {" "}
                        ·{" "}
                        <Link href={`/admin/submissions/${a.entityId}`} className="text-primary hover:underline">
                          {t("review.title")}
                        </Link>
                      </>
                    ) : null}
                  </span>
                  <time dateTime={a.createdAt.toISOString()} className="text-muted-foreground">
                    {format.dateTime(a.createdAt, { dateStyle: "medium", timeStyle: "short" })}
                  </time>
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : null}
    </div>
  );
}
