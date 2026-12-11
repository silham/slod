import { Suspense } from "react";
import type { Metadata } from "next";
import { getFormatter, getTranslations, setRequestLocale } from "next-intl/server";
import { getPathname } from "@/i18n/navigation";
import { hasCode } from "@/i18n/codes";
import { asLocale, type Locale } from "@/i18n/routing";
import { inputClass, one, PageHeading, pageNumber, Skeleton } from "@/components/admin/admin-ui";
import { EmptyState } from "@/components/catalogue/empty-state";
import { ScrollRegion } from "@/components/catalogue/scroll-region";
import { Pagination } from "@/components/catalogue/pagination";
import { buttonVariants } from "@/components/ui/button";
import { requirePageAccess } from "@/server/authz";
import { AUDIT_ENTITY_TYPES, listAuditLog } from "@/server/modules/administration/audit-log";

export async function generateMetadata({ params }: PageProps<"/[locale]/admin/audit">): Promise<Metadata> {
  const t = await getTranslations({ locale: asLocale((await params).locale), namespace: "Admin.auditLog" });
  return { title: t("title"), robots: { index: false, follow: false } };
}

export default async function AdminAuditPage({ params, searchParams }: PageProps<"/[locale]/admin/audit">) {
  const locale = asLocale((await params).locale);
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "Admin.auditLog" });
  return (
    <>
      <PageHeading title={t("title")} intro={t("intro")} />
      <Suspense fallback={<Skeleton />}>
        <Body locale={locale} searchParams={searchParams} />
      </Suspense>
    </>
  );
}

/** Compact one-line rendering of before/after/metadata JSON for the details column. */
function details(before: unknown, after: unknown, metadata: unknown): string {
  const parts: string[] = [];
  if (before && typeof before === "object" && after && typeof after === "object") {
    for (const [k, v] of Object.entries(after as Record<string, unknown>)) {
      const old = (before as Record<string, unknown>)[k];
      parts.push(`${k}: ${JSON.stringify(old)} → ${JSON.stringify(v)}`);
    }
  }
  if (metadata && typeof metadata === "object") {
    for (const [k, v] of Object.entries(metadata as Record<string, unknown>))
      parts.push(`${k}: ${typeof v === "string" ? v : JSON.stringify(v)}`);
  }
  const text = parts.join(" · ");
  return text.length > 300 ? `${text.slice(0, 299)}…` : text;
}

async function Body({ locale, searchParams }: { locale: Locale; searchParams: PageProps<"/[locale]/admin/audit">["searchParams"] }) {
  const actor = await requirePageAccess("audit.read", { returnTo: getPathname({ href: "/admin/audit", locale }), locale });
  const sp = await searchParams;
  const entityType = one(sp.entityType) ?? "";
  const entityId = (one(sp.entityId) ?? "").trim();
  const action = (one(sp.action) ?? "").trim();
  const log = await listAuditLog(actor, { entityType, entityId, action, page: pageNumber(one(sp.page)) });
  const t = await getTranslations({ locale, namespace: "Admin" });
  const format = await getFormatter({ locale });
  const hrefFor = (p: number) => `/admin/audit?${new URLSearchParams({ entityType, entityId, action, page: String(p) })}`;

  return (
    <div className="mt-6 space-y-6">
      <form method="get" className="flex flex-wrap items-end gap-3 rounded-xl border bg-card p-4">
        <label className="text-sm">
          <span className="block font-medium">{t("auditLog.entity")}</span>
          <select name="entityType" defaultValue={entityType} className={`${inputClass} h-9`}>
            <option value="">{t("auditLog.anyEntity")}</option>
            {AUDIT_ENTITY_TYPES.map((e) => (
              <option key={e} value={e}>
                {t(`auditLog.entities.${e}`)}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm">
          <span className="block font-medium">{t("auditLog.action")}</span>
          <input name="action" defaultValue={action} maxLength={60} className={`${inputClass} h-9`} />
        </label>
        <label className="min-w-72 flex-1 text-sm">
          <span className="block font-medium">{t("auditLog.entityId")}</span>
          <input name="entityId" defaultValue={entityId} className={`${inputClass} h-9 font-mono`} />
        </label>
        <button type="submit" className={buttonVariants({ variant: "outline" })}>
          {t("common.apply")}
        </button>
        <p className="ml-auto text-sm text-muted-foreground" role="status">
          {t("common.count", { count: log.total })}
        </p>
      </form>
      {log.items.length === 0 ? (
        <EmptyState>{t("common.empty")}</EmptyState>
      ) : (
        <ScrollRegion label={t("auditLog.title")} className="rounded-xl border bg-card">
          <table className="w-full text-left text-sm">
            <thead className="border-b bg-muted/50 text-xs text-muted-foreground">
              <tr>
                <th scope="col" className="px-4 py-2 font-medium">
                  {t("auditLog.columns.when")}
                </th>
                <th scope="col" className="px-4 py-2 font-medium">
                  {t("auditLog.columns.who")}
                </th>
                <th scope="col" className="px-4 py-2 font-medium">
                  {t("auditLog.columns.action")}
                </th>
                <th scope="col" className="px-4 py-2 font-medium">
                  {t("auditLog.columns.record")}
                </th>
                <th scope="col" className="px-4 py-2 font-medium">
                  {t("auditLog.columns.details")}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y align-top">
              {log.items.map((a) => (
                <tr key={a.id}>
                  <td className="px-4 py-2 whitespace-nowrap">
                    {format.dateTime(a.createdAt, { dateStyle: "medium", timeStyle: "short" })}
                  </td>
                  <td className="px-4 py-2">{a.actor?.name ?? t("auditLog.system")}</td>
                  <td className="px-4 py-2">
                    {hasCode(t, `audit.actions.${a.action}`) ? t(`audit.actions.${a.action}` as never) : a.action}
                  </td>
                  <td className="px-4 py-2 font-mono text-xs">
                    {hasCode(t, `auditLog.entities.${a.entityType}`) ? t(`auditLog.entities.${a.entityType}` as never) : a.entityType}
                    <br />
                    <span className="break-all text-muted-foreground">{a.entityId}</span>
                  </td>
                  <td className="max-w-md px-4 py-2 text-xs break-words text-muted-foreground">{details(a.before, a.after, a.metadata)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollRegion>
      )}
      <Pagination page={log.page} pageCount={log.pageCount} hrefFor={hrefFor} />
    </div>
  );
}
