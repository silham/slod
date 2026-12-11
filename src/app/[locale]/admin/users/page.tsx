import { Suspense } from "react";
import type { Metadata } from "next";
import { getFormatter, getTranslations, setRequestLocale } from "next-intl/server";
import { getPathname, Link } from "@/i18n/navigation";
import { asLocale, type Locale } from "@/i18n/routing";
import { inputClass, one, PageHeading, pageNumber, Skeleton } from "@/components/admin/admin-ui";
import { EmptyState } from "@/components/catalogue/empty-state";
import { Pagination } from "@/components/catalogue/pagination";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { requirePageAccess, STORED_ROLES, type StoredRole } from "@/server/authz";
import { listUsers } from "@/server/modules/administration/users";

export async function generateMetadata({ params }: PageProps<"/[locale]/admin/users">): Promise<Metadata> {
  const t = await getTranslations({ locale: asLocale((await params).locale), namespace: "Admin.users" });
  return { title: t("title"), robots: { index: false, follow: false } };
}

export default async function AdminUsersPage({ params, searchParams }: PageProps<"/[locale]/admin/users">) {
  const locale = asLocale((await params).locale);
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "Admin.users" });
  return (
    <>
      <PageHeading title={t("title")} intro={t("intro")} />
      <Suspense fallback={<Skeleton />}>
        <Body locale={locale} searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function Body({ locale, searchParams }: { locale: Locale; searchParams: PageProps<"/[locale]/admin/users">["searchParams"] }) {
  const actor = await requirePageAccess("user.manage", { returnTo: getPathname({ href: "/admin/users", locale }), locale });
  const sp = await searchParams;
  const q = one(sp.q) ?? "";
  const roleRaw = one(sp.role) ?? "";
  const role = (STORED_ROLES as readonly string[]).includes(roleRaw) ? (roleRaw as StoredRole) : undefined;
  const list = await listUsers(actor, { q, role, page: pageNumber(sp.page) });
  const t = await getTranslations({ locale, namespace: "Admin" });
  const roles = await getTranslations({ locale, namespace: "Dashboard.roles" });
  const format = await getFormatter({ locale });
  const hrefFor = (p: number) => `/admin/users?${new URLSearchParams({ q, role: role ?? "", page: String(p) })}`;

  return (
    <div className="mt-6 space-y-6">
      <form method="get" className="flex flex-wrap items-end gap-3 rounded-md border bg-card p-4">
        <label className="min-w-56 flex-1 text-sm">
          <span className="block font-medium">{t("users.searchLabel")}</span>
          <input type="search" name="q" defaultValue={q} className={`${inputClass} h-9`} />
        </label>
        <label className="text-sm">
          <span className="block font-medium">{t("users.detail.role")}</span>
          <select name="role" defaultValue={role ?? ""} className={`${inputClass} h-9`}>
            <option value="">{t("users.anyRole")}</option>
            {STORED_ROLES.map((r) => (
              <option key={r} value={r}>
                {roles(r)}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" className={buttonVariants({ variant: "outline" })}>
          {t("common.apply")}
        </button>
        <p className="ml-auto text-sm text-muted-foreground" role="status">
          {t("common.count", { count: list.total })}
        </p>
      </form>
      {list.items.length === 0 ? (
        <EmptyState>{t("common.empty")}</EmptyState>
      ) : (
        <ul className="divide-y rounded-md border bg-card">
          {list.items.map((u) => (
            <li key={u.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
              <div className="min-w-0">
                <Link href={`/admin/users/${u.id}`} className="font-medium hover:underline">
                  {u.name}
                </Link>
                <p className="mt-1 text-xs break-all text-muted-foreground">
                  {u.profile ? `@${u.profile.username} · ` : ""}
                  {u.email} · {t("users.submissions", { count: u._count.submissions })} ·{" "}
                  {format.dateTime(u.createdAt, { dateStyle: "medium" })}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {u.banned ? <Badge variant="warning">{t("users.suspended")}</Badge> : null}
                {!u.emailVerified ? <Badge variant="outline">{t("users.unverifiedEmail")}</Badge> : null}
                <Badge variant="muted">{roles(u.role)}</Badge>
              </div>
            </li>
          ))}
        </ul>
      )}
      <Pagination page={list.page} pageCount={list.pageCount} hrefFor={hrefFor} />
    </div>
  );
}
