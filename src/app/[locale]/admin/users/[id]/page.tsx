import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getFormatter, getTranslations, setRequestLocale } from "next-intl/server";
import { getPathname, Link } from "@/i18n/navigation";
import { asLocale, type Locale } from "@/i18n/routing";
import { ActionNotice, inputClass, one, Panel, Skeleton } from "@/components/admin/admin-ui";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { requirePageAccess } from "@/server/authz";
import { affiliationAction, userRoleAction, userSuspendAction } from "@/server/actions/admin";
import { getAdminUser } from "@/server/modules/administration/users";

export const instant = false;

export async function generateMetadata({ params }: PageProps<"/[locale]/admin/users/[id]">): Promise<Metadata> {
  const t = await getTranslations({ locale: asLocale((await params).locale), namespace: "Admin.users" });
  return { title: t("title"), robots: { index: false, follow: false } };
}

export default async function AdminUserPage({ params, searchParams }: PageProps<"/[locale]/admin/users/[id]">) {
  const { locale: raw, id } = await params;
  const locale = asLocale(raw);
  setRequestLocale(locale);
  return (
    <Suspense fallback={<Skeleton className="h-96" />}>
      <Detail locale={locale} id={id} searchParams={searchParams} />
    </Suspense>
  );
}

async function Detail({
  locale,
  id,
  searchParams,
}: {
  locale: Locale;
  id: string;
  searchParams: PageProps<"/[locale]/admin/users/[id]">["searchParams"];
}) {
  const actor = await requirePageAccess("user.manage", { returnTo: getPathname({ href: `/admin/users/${id}`, locale }), locale });
  const u = await getAdminUser(actor, id);
  if (!u) notFound();
  const sp = await searchParams;
  const t = await getTranslations({ locale, namespace: "Admin" });
  const roles = await getTranslations({ locale, namespace: "Dashboard.roles" });
  const format = await getFormatter({ locale });
  const hidden = (
    <>
      <input type="hidden" name="id" value={u.id} />
      <input type="hidden" name="locale" value={locale} />
    </>
  );

  return (
    <div className="space-y-8">
      <div>
        <Link href="/admin/users" className="text-sm text-primary hover:underline">
          {t("users.detail.back")}
        </Link>
        <div className="mt-3 flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <h1 className="text-2xl font-semibold tracking-tight break-words sm:text-3xl">{u.name}</h1>
            <p className="mt-1 text-sm break-all text-muted-foreground">
              {u.profile ? `@${u.profile.username} · ` : ""}
              {u.email} · {t("users.detail.joined", { date: format.dateTime(u.createdAt, { dateStyle: "medium" }) })}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {u.banned ? <Badge variant="warning">{t("users.suspended")}</Badge> : null}
            {!u.emailVerified ? <Badge variant="outline">{t("users.unverifiedEmail")}</Badge> : null}
            <Badge variant="muted">{roles(u.role)}</Badge>
          </div>
        </div>
      </div>

      <ActionNotice locale={locale} done={one(sp.done)} error={one(sp.error)} />
      {u.banned && u.banReason ? <p className="text-sm">{t("users.detail.suspendedBecause", { reason: u.banReason })}</p> : null}
      {!u.manageable ? <p className="text-sm text-muted-foreground">{t("users.detail.notManageable")}</p> : null}

      {u.manageable ? (
        <div className="grid gap-6 lg:grid-cols-2">
          <Panel id="role" title={t("users.detail.changeRole")}>
            <form action={userRoleAction} className="space-y-3">
              {hidden}
              <label className="block text-sm">
                <span className="font-medium">{t("users.detail.role")}</span>
                <select name="role" defaultValue={u.role} className={`${inputClass} h-10`} aria-describedby="role-hint">
                  {u.assignable.map((r) => (
                    <option key={r} value={r}>
                      {roles(r)}
                    </option>
                  ))}
                </select>
                <span id="role-hint" className="mt-1 block text-xs text-muted-foreground">
                  {t("users.detail.roleHint")}
                </span>
              </label>
              <button type="submit" className={buttonVariants({ variant: "outline" })}>
                {t("common.save")}
              </button>
            </form>
          </Panel>
          <Panel id="suspend" title={u.banned ? t("users.detail.unsuspend") : t("users.detail.suspend")}>
            <form action={userSuspendAction} className="space-y-3">
              {hidden}
              <input type="hidden" name="suspended" value={u.banned ? "false" : "true"} />
              {!u.banned ? (
                <>
                  <p className="text-sm text-muted-foreground">{t("users.detail.suspendHint")}</p>
                  <label className="block text-sm">
                    <span className="font-medium">{t("common.reason")}</span>
                    <textarea name="reason" required minLength={3} maxLength={1000} rows={2} className={`${inputClass} py-2`} />
                  </label>
                </>
              ) : null}
              <button type="submit" className={buttonVariants({ variant: u.banned ? "default" : "outline" })}>
                {u.banned ? t("users.detail.unsuspend") : t("users.detail.suspend")}
              </button>
            </form>
          </Panel>
        </div>
      ) : null}

      <Panel id="affiliation" title={t("users.detail.affiliation")}>
        {u.profile?.affiliationText ? (
          <div className="space-y-3 text-sm">
            <p>
              {u.profile.affiliationText} ·{" "}
              {u.profile.affiliationVerifiedAt
                ? t("users.detail.verifiedOn", { date: format.dateTime(u.profile.affiliationVerifiedAt, { dateStyle: "medium" }) })
                : t("users.detail.unverified")}
            </p>
            <p className="text-muted-foreground">{t("users.detail.verifyHint")}</p>
            <form action={affiliationAction}>
              {hidden}
              <input type="hidden" name="verified" value={u.profile.affiliationVerifiedAt ? "false" : "true"} />
              <button type="submit" className={buttonVariants({ variant: "outline" })}>
                {u.profile.affiliationVerifiedAt ? t("users.detail.unverify") : t("users.detail.verify")}
              </button>
            </form>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">{t("users.detail.affiliationNone")}</p>
        )}
      </Panel>
    </div>
  );
}
