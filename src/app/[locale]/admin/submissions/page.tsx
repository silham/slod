import { Suspense } from "react";
import type { Metadata } from "next";
import { getFormatter, getTranslations, setRequestLocale } from "next-intl/server";
import { getPathname, Link } from "@/i18n/navigation";
import { asLocale, type Locale } from "@/i18n/routing";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { EmptyState } from "@/components/catalogue/empty-state";
import { Pagination } from "@/components/catalogue/pagination";
import { requirePageAccess } from "@/server/authz";
import { listReviewQueue, QUEUE_FILTERS, type QueueFilter } from "@/server/modules/review/queue";

const TYPES = ["EXTERNAL_REPOSITORY", "DIRECT_UPLOAD", "GOVERNMENT_SOURCE"] as const;

export async function generateMetadata({ params }: PageProps<"/[locale]/admin/submissions">): Promise<Metadata> {
  const t = await getTranslations({ locale: asLocale((await params).locale), namespace: "Admin.queue" });
  return { title: t("title"), robots: { index: false, follow: false } };
}

export default async function ReviewQueuePage({ params, searchParams }: PageProps<"/[locale]/admin/submissions">) {
  const locale = asLocale((await params).locale);
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "Admin.queue" });
  return (
    <>
      <h1 className="text-3xl font-semibold tracking-tight">{t("title")}</h1>
      <p className="mt-2 text-muted-foreground">{t("intro")}</p>
      <Suspense fallback={<div className="mt-8 h-64 animate-pulse rounded-xl bg-muted" aria-hidden="true" />}>
        <Body locale={locale} searchParams={searchParams} />
      </Suspense>
    </>
  );
}

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

async function Body({ locale, searchParams }: { locale: Locale; searchParams: PageProps<"/[locale]/admin/submissions">["searchParams"] }) {
  const actor = await requirePageAccess("submission.review", {
    returnTo: getPathname({ href: "/admin/submissions", locale }),
    locale,
  });
  const sp = await searchParams;
  const filterRaw = one(sp.filter);
  const filter: QueueFilter = (QUEUE_FILTERS as readonly string[]).includes(filterRaw ?? "") ? (filterRaw as QueueFilter) : "open";
  const typeRaw = one(sp.type);
  const type = (TYPES as readonly string[]).includes(typeRaw ?? "") ? (typeRaw as (typeof TYPES)[number]) : undefined;
  const page = Number.parseInt(one(sp.page) ?? "1", 10) || 1;

  const queue = await listReviewQueue(actor, { filter, type, page });
  const t = await getTranslations({ locale, namespace: "Admin.queue" });
  const enums = await getTranslations({ locale, namespace: "Enums" });
  const format = await getFormatter({ locale });
  const hrefFor = (p: number) => {
    const q = new URLSearchParams({ filter, ...(type ? { type } : {}), page: String(p) });
    return `/admin/submissions?${q}`;
  };

  return (
    <div className="mt-6 space-y-6">
      <form method="get" className="flex flex-wrap items-end gap-3 rounded-xl border bg-card p-4">
        <label className="text-sm">
          <span className="block font-medium">{t("filters.label")}</span>
          <select name="filter" defaultValue={filter} className="mt-1 h-9 rounded-lg border bg-background px-2 text-sm">
            {QUEUE_FILTERS.map((f) => (
              <option key={f} value={f}>
                {t(`filters.${f}`)}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm">
          <span className="block font-medium">{t("type")}</span>
          <select name="type" defaultValue={type ?? ""} className="mt-1 h-9 rounded-lg border bg-background px-2 text-sm">
            <option value="">{t("anyType")}</option>
            {TYPES.map((ty) => (
              <option key={ty} value={ty}>
                {enums(`SubmissionType.${ty}`)}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" className={buttonVariants({ variant: "outline" })}>
          {t("apply")}
        </button>
        <p className="ml-auto text-sm text-muted-foreground" role="status">
          {t("count", { count: queue.total })}
        </p>
      </form>

      {queue.items.length === 0 ? (
        <EmptyState>{t("empty")}</EmptyState>
      ) : (
        <ul className="divide-y rounded-xl border bg-card">
          {queue.items.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
              <div className="min-w-0">
                <Link href={`/admin/submissions/${s.id}`} className="font-medium hover:underline">
                  {s.title ?? t("untitled")}
                </Link>
                <p className="mt-1 text-xs text-muted-foreground">
                  {enums(`SubmissionType.${s.type}`)}
                  {s.kind === "UPDATE" ? ` · ${enums("SubmissionKind.UPDATE")}` : ""} · {s.submitter.name}
                  {s.submitter.username ? ` (@${s.submitter.username})` : ""}
                  {s.submittedAt ? ` · ${format.dateTime(s.submittedAt, { dateStyle: "medium" })}` : ""}
                </p>
              </div>
              <div className="flex items-center gap-2">
                {s.mine ? <Badge variant="outline">{t("yours")}</Badge> : null}
                <Badge variant={s.status === "NEEDS_CHANGES" ? "warning" : s.status === "APPROVED" ? "primary" : "muted"}>
                  {enums(`SubmissionStatus.${s.status}`)}
                </Badge>
              </div>
            </li>
          ))}
        </ul>
      )}
      <Pagination page={queue.page} pageCount={queue.pageCount} hrefFor={hrefFor} />
    </div>
  );
}
