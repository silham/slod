import { Suspense } from "react";
import type { Metadata } from "next";
import { getFormatter, getTranslations, setRequestLocale } from "next-intl/server";
import { getPathname, Link } from "@/i18n/navigation";
import { asLocale, type Locale } from "@/i18n/routing";
import { ActionNotice, inputClass, one, PageHeading, Skeleton } from "@/components/admin/admin-ui";
import { EmptyState } from "@/components/catalogue/empty-state";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { requirePageAccess } from "@/server/authz";
import { issueStatusAction } from "@/server/actions/admin";
import { ISSUE_FILTERS, ISSUE_STATUSES, listIssues, type IssueFilter } from "@/server/modules/administration/issues";

export async function generateMetadata({ params }: PageProps<"/[locale]/admin/issues">): Promise<Metadata> {
  const t = await getTranslations({ locale: asLocale((await params).locale), namespace: "Admin.issues" });
  return { title: t("title"), robots: { index: false, follow: false } };
}

export default async function AdminIssuesPage({ params, searchParams }: PageProps<"/[locale]/admin/issues">) {
  const locale = asLocale((await params).locale);
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "Admin.issues" });
  return (
    <>
      <PageHeading title={t("title")} intro={t("intro")} />
      <Suspense fallback={<Skeleton />}>
        <Body locale={locale} searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function Body({ locale, searchParams }: { locale: Locale; searchParams: PageProps<"/[locale]/admin/issues">["searchParams"] }) {
  const actor = await requirePageAccess("issue.manage", { returnTo: getPathname({ href: "/admin/issues", locale }), locale });
  const sp = await searchParams;
  const raw = one(sp.filter) ?? "open";
  const filter: IssueFilter = (ISSUE_FILTERS as readonly string[]).includes(raw) ? (raw as IssueFilter) : "open";
  const issues = await listIssues(actor, filter);
  const t = await getTranslations({ locale, namespace: "Admin" });
  const enums = await getTranslations({ locale, namespace: "Enums" });
  const format = await getFormatter({ locale });

  return (
    <div className="mt-6 space-y-6">
      <nav aria-label={t("common.status")} className="flex flex-wrap gap-2">
        {ISSUE_FILTERS.map((f) => (
          <Link
            key={f}
            href={`/admin/issues?filter=${f}`}
            aria-current={f === filter ? "page" : undefined}
            className={cn(buttonVariants({ variant: f === filter ? "default" : "outline", size: "sm" }))}
          >
            {t(`issues.filters.${f}`)}
          </Link>
        ))}
      </nav>
      <ActionNotice locale={locale} done={one(sp.done)} error={one(sp.error)} />
      {issues.length === 0 ? (
        <EmptyState>{t("common.empty")}</EmptyState>
      ) : (
        <ul className="space-y-4">
          {issues.map((issue) => (
            <li key={issue.id} className="rounded-md border bg-card p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-medium">
                    {enums(`IssueType.${issue.type}`)} ·{" "}
                    <Link href={`/admin/datasets/${issue.dataset.id}`} className="text-primary hover:underline">
                      {issue.dataset.title}
                    </Link>
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {t("issues.reportedBy", {
                      name: issue.reporter?.name ?? t("issues.anonymous"),
                      date: format.dateTime(issue.createdAt, { dateStyle: "medium" }),
                    })}
                  </p>
                </div>
                <Badge variant={issue.status === "OPEN" ? "warning" : "muted"}>{enums(`IssueStatus.${issue.status}`)}</Badge>
              </div>
              <p className="mt-3 text-sm break-words whitespace-pre-line">{issue.description}</p>
              {issue.resolutionNote ? (
                <p className="mt-2 text-sm text-muted-foreground">
                  <span className="font-medium">{t("issues.note")}:</span> {issue.resolutionNote}
                </p>
              ) : null}
              <form action={issueStatusAction} className="mt-4 flex flex-wrap items-end gap-3">
                <input type="hidden" name="id" value={issue.id} />
                <input type="hidden" name="locale" value={locale} />
                <label className="text-sm">
                  <span className="block font-medium">{t("common.status")}</span>
                  <select name="status" defaultValue={issue.status} className={`${inputClass} h-9`}>
                    {ISSUE_STATUSES.map((s) => (
                      <option key={s} value={s}>
                        {enums(`IssueStatus.${s}`)}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="min-w-56 flex-1 text-sm">
                  <span className="block font-medium">{t("issues.note")}</span>
                  <input name="note" maxLength={2000} className={`${inputClass} h-9`} />
                </label>
                <button type="submit" className={buttonVariants({ variant: "outline", size: "sm" })}>
                  {t("issues.setStatus")}
                </button>
              </form>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
