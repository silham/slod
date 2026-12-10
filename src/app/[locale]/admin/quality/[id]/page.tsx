import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getFormatter, getTranslations, setRequestLocale } from "next-intl/server";
import { getPathname, Link } from "@/i18n/navigation";
import { codeText, hasCode } from "@/i18n/codes";
import { asLocale, type Locale } from "@/i18n/routing";
import { ActionNotice, one, Skeleton } from "@/components/admin/admin-ui";
import { CheckResults, RunSummary } from "@/components/quality/check-results";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { can, requirePageAccess } from "@/server/authz";
import { validateDatasetAction } from "@/server/actions/admin";
import { getValidationRun } from "@/server/modules/administration/quality";

export const instant = false;

export async function generateMetadata({ params }: PageProps<"/[locale]/admin/quality/[id]">): Promise<Metadata> {
  const t = await getTranslations({ locale: asLocale((await params).locale), namespace: "Admin.quality.run" });
  return { title: t("title"), robots: { index: false, follow: false } };
}

export default async function AdminRunPage({ params, searchParams }: PageProps<"/[locale]/admin/quality/[id]">) {
  const { locale: raw, id } = await params;
  const locale = asLocale(raw);
  setRequestLocale(locale);
  return (
    <Suspense fallback={<Skeleton className="h-96" />}>
      <Run locale={locale} id={id} searchParams={searchParams} />
    </Suspense>
  );
}

async function Run({
  locale,
  id,
  searchParams,
}: {
  locale: Locale;
  id: string;
  searchParams: PageProps<"/[locale]/admin/quality/[id]">["searchParams"];
}) {
  const actor = await requirePageAccess("validation.read", { returnTo: getPathname({ href: `/admin/quality/${id}`, locale }), locale });
  const run = await getValidationRun(actor, id);
  if (!run) notFound();
  const sp = await searchParams;
  const t = await getTranslations({ locale, namespace: "Admin.quality.run" });
  const quality = await getTranslations({ locale, namespace: "Quality" });
  const tDetail = await getTranslations({ locale, namespace: "Admin.datasets.detail" });
  const enums = await getTranslations({ locale, namespace: "Enums" });
  const format = await getFormatter({ locale });
  const dateTime = (x: Date) => format.dateTime(x, { dateStyle: "medium", timeStyle: "short" });
  const summary = (run.summary ?? {}) as Record<string, unknown>;
  const error = typeof summary.error === "string" ? summary.error : null;
  const requiredFailed = typeof summary.requiredFailed === "number" ? summary.requiredFailed : null;
  const canRerun = run.dataset?.publicationStatus === "PUBLISHED" && can(actor, "validation.rerun");

  return (
    <div className="space-y-6">
      <div>
        <Link href="/admin/quality" className="text-sm text-primary hover:underline">
          {t("back")}
        </Link>
        <h1 className="mt-3 text-2xl font-semibold tracking-tight sm:text-3xl">{t("title")}</h1>
        {run.dataset ? (
          <p className="mt-1 text-sm">
            {t("dataset")}:{" "}
            {can(actor, "dataset.edit") ? (
              <Link href={`/admin/datasets/${run.dataset.id}`} className="text-primary hover:underline">
                {run.dataset.title}
              </Link>
            ) : (
              run.dataset.title
            )}
          </p>
        ) : null}
      </div>

      <ActionNotice locale={locale} done={one(sp.done)} error={one(sp.error)} />

      <div className="flex flex-wrap items-center gap-2 text-sm">
        <Badge variant="outline">{enums(`ValidationRunKind.${run.kind}`)}</Badge>
        <Badge variant={run.status === "FAILED" ? "warning" : "muted"}>{enums(`ValidationRunStatus.${run.status}`)}</Badge>
        {run.datasetVersion ? <span>{t("version", { version: run.datasetVersion })}</span> : null}
        {run.kind === "AUTOMATED" ? <span className="font-mono text-xs">{t("validator", { version: run.validatorVersion })}</span> : null}
      </div>
      <ul className="space-y-1 text-sm text-muted-foreground">
        <li>{run.triggeredBy ? t("triggeredBy", { name: run.triggeredBy.name }) : t("automatic")}</li>
        {run.startedAt ? <li>{t("started", { date: dateTime(run.startedAt) })}</li> : null}
        <li>{run.finishedAt ? t("finished", { date: dateTime(run.finishedAt) }) : t("notFinished")}</li>
      </ul>

      {error ? (
        <p role="status" className="rounded-lg border border-warning/40 bg-warning-surface p-3 text-sm text-warning">
          {hasCode(quality, `messages.${error}`) ? codeText(quality, `messages.${error}`, "messages.unknown") : t("error", { code: error })}
        </p>
      ) : null}
      {run.kind === "AUTOMATED" && run.status === "COMPLETED" ? (
        <div className="space-y-1 text-sm">
          <p>
            <RunSummary locale={locale} summary={run.summary} />
          </p>
          {requiredFailed !== null ? <p className="text-muted-foreground">{t("requiredFailed", { count: requiredFailed })}</p> : null}
        </div>
      ) : null}

      {canRerun && run.dataset ? (
        <form action={validateDatasetAction}>
          <input type="hidden" name="id" value={run.dataset.id} />
          <input type="hidden" name="fromRun" value={run.id} />
          <input type="hidden" name="locale" value={locale} />
          <button type="submit" className={buttonVariants({ variant: "outline" })}>
            {tDetail("runValidation")}
          </button>
        </form>
      ) : null}

      {run.results.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("noResults")}</p>
      ) : (
        <CheckResults locale={locale} results={run.results} label={t("title")} showSeverity />
      )}
    </div>
  );
}
