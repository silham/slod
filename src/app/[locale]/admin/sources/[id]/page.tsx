import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { getPathname, Link } from "@/i18n/navigation";
import { asLocale, type Locale } from "@/i18n/routing";
import { ActionNotice, inputClass, one, Panel, Skeleton } from "@/components/admin/admin-ui";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { requirePageAccess } from "@/server/authz";
import { publicationStateAction, sourceStateAction } from "@/server/actions/admin";
import { DISCOVERY_STATUSES, getAdminSource } from "@/server/modules/administration/sources";

export const instant = false;

export async function generateMetadata({ params }: PageProps<"/[locale]/admin/sources/[id]">): Promise<Metadata> {
  const t = await getTranslations({ locale: asLocale((await params).locale), namespace: "Admin.sources" });
  return { title: t("title"), robots: { index: false, follow: false } };
}

export default async function AdminSourcePage({ params, searchParams }: PageProps<"/[locale]/admin/sources/[id]">) {
  const { locale: raw, id } = await params;
  const locale = asLocale(raw);
  setRequestLocale(locale);
  return (
    <Suspense fallback={<Skeleton className="h-96" />}>
      <Detail locale={locale} id={id} searchParams={searchParams} />
    </Suspense>
  );
}

async function StateForm({
  action,
  id,
  sourceId,
  locale,
  isPublic,
  status,
  label,
}: {
  action: (form: FormData) => Promise<void>;
  id: string;
  sourceId?: string;
  locale: Locale;
  isPublic: boolean;
  status: string;
  label: string;
}) {
  const t = await getTranslations({ locale, namespace: "Admin" });
  const enums = await getTranslations({ locale, namespace: "Enums" });
  return (
    <div className="flex flex-wrap items-end gap-3">
      <form action={action} className="flex flex-wrap items-end gap-2">
        <input type="hidden" name="id" value={id} />
        {sourceId ? <input type="hidden" name="sourceId" value={sourceId} /> : null}
        <input type="hidden" name="locale" value={locale} />
        <label className="text-sm">
          <span className="block font-medium">{t("sources.detail.discoveryStatus")}</span>
          <select
            name="discoveryStatus"
            defaultValue={status}
            className={`${inputClass} h-9`}
            aria-label={`${t("sources.detail.discoveryStatus")}: ${label}`}
          >
            {DISCOVERY_STATUSES.map((s) => (
              <option key={s} value={s}>
                {enums(`SourceDiscoveryStatus.${s}`)}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" className={buttonVariants({ variant: "outline", size: "sm" })}>
          {t("common.save")}
        </button>
      </form>
      <form action={action}>
        <input type="hidden" name="id" value={id} />
        {sourceId ? <input type="hidden" name="sourceId" value={sourceId} /> : null}
        <input type="hidden" name="locale" value={locale} />
        <input type="hidden" name="isPublic" value={isPublic ? "false" : "true"} />
        <button type="submit" className={buttonVariants({ variant: isPublic ? "outline" : "default", size: "sm" })}>
          {isPublic ? t("sources.detail.makePrivate") : t("sources.detail.makePublic")}
        </button>
      </form>
    </div>
  );
}

async function Detail({
  locale,
  id,
  searchParams,
}: {
  locale: Locale;
  id: string;
  searchParams: PageProps<"/[locale]/admin/sources/[id]">["searchParams"];
}) {
  const actor = await requirePageAccess("source.manage", { returnTo: getPathname({ href: `/admin/sources/${id}`, locale }), locale });
  const s = await getAdminSource(actor, id);
  if (!s) notFound();
  const sp = await searchParams;
  const t = await getTranslations({ locale, namespace: "Admin" });
  const enums = await getTranslations({ locale, namespace: "Enums" });

  return (
    <div className="space-y-8">
      <div>
        <Link href="/admin/sources" className="text-sm text-primary hover:underline">
          {t("sources.detail.back")}
        </Link>
        <div className="mt-3 flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <h1 className="text-2xl font-semibold tracking-tight break-words sm:text-3xl">
              {s.name}
              {s.acronym ? ` (${s.acronym})` : ""}
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              {enums(`InstitutionType.${s.institutionType}`)}
              {s.website ? (
                <>
                  {" · "}
                  <a href={s.website} target="_blank" rel="noopener noreferrer nofollow" className="break-all text-primary hover:underline">
                    {s.website}
                  </a>
                </>
              ) : null}
            </p>
          </div>
          <div className="flex gap-2">
            <Badge variant="muted">{enums(`SourceDiscoveryStatus.${s.discoveryStatus}`)}</Badge>
            <Badge variant={s.isPublic ? "primary" : "outline"}>{s.isPublic ? t("common.public") : t("common.private")}</Badge>
          </div>
        </div>
      </div>

      <ActionNotice locale={locale} done={one(sp.done)} error={one(sp.error)} />
      {s.isPublic ? (
        <Link href={`/sources/${s.slug}`} className={buttonVariants({ variant: "outline" })}>
          {t("common.viewPublic")}
        </Link>
      ) : (
        <p className="text-sm text-muted-foreground">{t("sources.detail.privateHint")}</p>
      )}

      <Panel id="state" title={t("sources.detail.state")}>
        <StateForm action={sourceStateAction} id={s.id} locale={locale} isPublic={s.isPublic} status={s.discoveryStatus} label={s.name} />
      </Panel>

      <Panel id="publications" title={t("sources.detail.publications")}>
        {s.publications.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("sources.detail.noPublications")}</p>
        ) : (
          <ul className="divide-y">
            {s.publications.map((p) => (
              <li key={p.id} className="space-y-2 py-3 text-sm">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <a
                      href={p.url}
                      target="_blank"
                      rel="noopener noreferrer nofollow"
                      className="font-medium break-words text-primary hover:underline"
                    >
                      {p.title}
                    </a>
                    <p className="text-xs text-muted-foreground">
                      {enums(`PublicationType.${p.publicationType}`)}
                      {p.publicationYear ? ` · ${p.publicationYear}` : ""}
                    </p>
                  </div>
                  <Badge variant={p.isPublic ? "primary" : "outline"}>{p.isPublic ? t("common.public") : t("common.private")}</Badge>
                </div>
                <StateForm
                  action={publicationStateAction}
                  id={p.id}
                  sourceId={s.id}
                  locale={locale}
                  isPublic={p.isPublic}
                  status={p.discoveryStatus}
                  label={p.title}
                />
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
  );
}
