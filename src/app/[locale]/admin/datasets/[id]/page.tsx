import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getFormatter, getTranslations, setRequestLocale } from "next-intl/server";
import { getPathname, Link } from "@/i18n/navigation";
import { asLocale, type Locale } from "@/i18n/routing";
import { ActionNotice, inputClass, one, Panel, Skeleton } from "@/components/admin/admin-ui";
import { ImageField } from "@/components/images/image-field";
import { datasetImageSrc } from "@/lib/images";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { can, requirePageAccess } from "@/server/authz";
import {
  archiveDatasetAction,
  availabilityCheckAction,
  featureDatasetAction,
  manualFindingAction,
  validateDatasetAction,
  verificationLevelAction,
} from "@/server/actions/admin";
import { getAdminDataset } from "@/server/modules/administration/datasets";
import { getDatasetQuality, MANUAL_OUTCOMES } from "@/server/modules/administration/quality";
import { RunSummary } from "@/components/quality/check-results";

export const instant = false;

const LEVELS = ["COMMUNITY_SUBMITTED", "METADATA_REVIEWED", "DATA_VALIDATED"] as const;

export async function generateMetadata({ params }: PageProps<"/[locale]/admin/datasets/[id]">): Promise<Metadata> {
  const t = await getTranslations({ locale: asLocale((await params).locale), namespace: "Admin.datasets" });
  return { title: t("title"), robots: { index: false, follow: false } };
}

export default async function AdminDatasetPage({ params, searchParams }: PageProps<"/[locale]/admin/datasets/[id]">) {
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
  searchParams: PageProps<"/[locale]/admin/datasets/[id]">["searchParams"];
}) {
  const actor = await requirePageAccess("dataset.edit", { returnTo: getPathname({ href: `/admin/datasets/${id}`, locale }), locale });
  const [d, quality] = await Promise.all([getAdminDataset(actor, id), getDatasetQuality(actor, id)]);
  if (!d) notFound();
  const sp = await searchParams;
  const t = await getTranslations({ locale, namespace: "Admin" });
  const enums = await getTranslations({ locale, namespace: "Enums" });
  const format = await getFormatter({ locale });
  const archived = d.publicationStatus === "ARCHIVED";
  const date = (x: Date) => format.dateTime(x, { dateStyle: "medium" });
  const dateTime = (x: Date) => format.dateTime(x, { dateStyle: "medium", timeStyle: "short" });
  const canRun = !archived && can(actor, "validation.rerun");
  const latestAutomated = quality?.runs.find((r) => r.kind === "AUTOMATED") ?? null;

  return (
    <div className="space-y-8">
      <div>
        <Link href="/admin/datasets" className="text-sm text-primary hover:underline">
          {t("datasets.detail.back")}
        </Link>
        <div className="mt-3 flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <h1 className="heading-serif text-2xl break-words sm:text-3xl">{d.title}</h1>
            <p className="mt-1 text-sm text-muted-foreground">
              {d.slug} · {t("datasets.version", { version: d.version })} · {t("datasets.by", { name: d.contributor.displayName })} ·{" "}
              {t("datasets.detail.issues", { count: d._count.issues })}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {d.featured ? <Badge variant="outline">{t("datasets.featured")}</Badge> : null}
            <Badge variant={archived ? "warning" : "primary"}>{enums(`PublicationStatus.${d.publicationStatus}`)}</Badge>
          </div>
        </div>
      </div>

      <ActionNotice locale={locale} done={one(sp.done)} error={one(sp.error)} />

      <div className="flex flex-wrap gap-3">
        {!archived ? (
          <Link href={`/datasets/${d.slug}`} className={buttonVariants({ variant: "outline" })}>
            {t("common.viewPublic")}
          </Link>
        ) : null}
        {!archived && can(actor, "dataset.feature") ? (
          <form action={featureDatasetAction}>
            <input type="hidden" name="id" value={d.id} />
            <input type="hidden" name="locale" value={locale} />
            <input type="hidden" name="featured" value={d.featured ? "false" : "true"} />
            <button type="submit" className={buttonVariants({ variant: "outline" })}>
              {d.featured ? t("datasets.detail.unfeature") : t("datasets.detail.feature")}
            </button>
          </form>
        ) : null}
      </div>
      <p className="text-sm text-muted-foreground">{t("datasets.detail.editNote")}</p>

      <Panel id="image" title={t("datasets.detail.image")}>
        <ImageField
          target="dataset"
          id={d.id}
          src={datasetImageSrc(d.id, d.imageKey, d.category.imageKey)}
          isOwn={Boolean(d.imageKey)}
          note={
            d.imageKey
              ? t("datasets.detail.imageOwn")
              : d.category.imageKey
                ? t("datasets.detail.imageCategory", { category: d.category.name })
                : t("datasets.detail.imageDefault")
          }
        />
      </Panel>

      <div className="grid gap-6 lg:grid-cols-2">
        {can(actor, "dataset.archive") ? (
          <Panel id="state" title={t("datasets.detail.state")}>
            <form action={archiveDatasetAction} className="space-y-3">
              <input type="hidden" name="id" value={d.id} />
              <input type="hidden" name="locale" value={locale} />
              <input type="hidden" name="archived" value={archived ? "false" : "true"} />
              {!archived ? <p className="text-sm text-muted-foreground">{t("datasets.detail.archiveHint")}</p> : null}
              <label className="block text-sm">
                <span className="font-medium">{t("common.reason")}</span>
                <textarea
                  name="reason"
                  required
                  minLength={3}
                  maxLength={2000}
                  rows={2}
                  className={`${inputClass} py-2`}
                  aria-describedby="reason-hint"
                />
                <span id="reason-hint" className="mt-1 block text-xs text-muted-foreground">
                  {t("common.reasonHint")}
                </span>
              </label>
              <button type="submit" className={buttonVariants({ variant: archived ? "default" : "outline" })}>
                {archived ? t("datasets.detail.restore") : t("datasets.detail.archive")}
              </button>
            </form>
          </Panel>
        ) : null}

        {can(actor, "verification.set") ? (
          <Panel id="level" title={t("datasets.detail.level")}>
            <form action={verificationLevelAction} className="space-y-3">
              <input type="hidden" name="id" value={d.id} />
              <input type="hidden" name="locale" value={locale} />
              <label className="block text-sm">
                <span className="font-medium">{t("datasets.detail.level")}</span>
                <select name="level" defaultValue={d.verificationLevel} className={`${inputClass} h-10`}>
                  {LEVELS.map((l) => (
                    <option key={l} value={l}>
                      {enums(`VerificationLevel.${l}`)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-sm">
                <span className="font-medium">{t("datasets.detail.levelRationale")}</span>
                <textarea
                  name="rationale"
                  required
                  minLength={3}
                  maxLength={2000}
                  rows={2}
                  className={`${inputClass} py-2`}
                  aria-describedby="rationale-hint"
                />
                <span id="rationale-hint" className="mt-1 block text-xs text-muted-foreground">
                  {t("datasets.detail.levelRationaleHint")}
                </span>
              </label>
              <button type="submit" className={buttonVariants({ variant: "outline" })}>
                {t("datasets.detail.setLevel")}
              </button>
            </form>
          </Panel>
        ) : null}
      </div>

      {quality ? (
        <div className="grid gap-6 lg:grid-cols-2">
          <Panel id="quality" title={t("datasets.detail.quality")}>
            <div className="space-y-2 text-sm">
              <p className="font-medium">{t("datasets.detail.latestRun")}</p>
              {latestAutomated ? (
                <p className="flex flex-wrap items-center gap-2">
                  <Badge variant={latestAutomated.status === "FAILED" ? "warning" : "muted"}>
                    {enums(`ValidationRunStatus.${latestAutomated.status}`)}
                  </Badge>
                  {latestAutomated.datasetVersion ? (
                    <span>{t("datasets.detail.runVersion", { version: latestAutomated.datasetVersion })}</span>
                  ) : null}
                  <span className="text-muted-foreground">{dateTime(latestAutomated.finishedAt ?? latestAutomated.createdAt)}</span>
                  <Link
                    href={`/admin/quality/${latestAutomated.id}`}
                    className="inline-flex min-h-6 items-center text-primary hover:underline"
                  >
                    {t("datasets.detail.viewRun")}
                  </Link>
                </p>
              ) : (
                <p className="text-muted-foreground">{t("datasets.detail.noRuns")}</p>
              )}
              {latestAutomated?.status === "COMPLETED" ? (
                <p className="text-muted-foreground">
                  <RunSummary locale={locale} summary={latestAutomated.summary} />
                </p>
              ) : null}
            </div>
            {canRun ? (
              <form action={validateDatasetAction} className="space-y-2">
                <input type="hidden" name="id" value={d.id} />
                <input type="hidden" name="locale" value={locale} />
                <p className="text-xs text-muted-foreground">{t("datasets.detail.runHint")}</p>
                <button type="submit" className={buttonVariants({ variant: "outline" })}>
                  {t("datasets.detail.runValidation")}
                </button>
              </form>
            ) : null}
            {quality.runs.length > 0 ? (
              <div className="space-y-2 border-t pt-3">
                <h3 className="text-sm font-medium">{t("datasets.detail.history")}</h3>
                <ul className="space-y-2 text-sm">
                  {quality.runs.map((r) => (
                    <li key={r.id} className="flex flex-wrap items-center gap-2">
                      <Badge variant="outline">{enums(`ValidationRunKind.${r.kind}`)}</Badge>
                      {r.kind === "MANUAL" && r.results[0] ? (
                        <Badge variant={r.results[0].outcome === "PASS" ? "default" : "warning"}>
                          {enums(`ValidationOutcome.${r.results[0].outcome}`)}
                        </Badge>
                      ) : (
                        <Badge variant={r.status === "FAILED" ? "warning" : "muted"}>{enums(`ValidationRunStatus.${r.status}`)}</Badge>
                      )}
                      <span className="text-muted-foreground">
                        {dateTime(r.createdAt)}
                        {r.triggeredBy ? ` · ${r.triggeredBy.name}` : ""}
                      </span>
                      <Link href={`/admin/quality/${r.id}`} className="inline-flex min-h-6 items-center text-primary hover:underline">
                        {t("datasets.detail.viewRun")}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </Panel>

          <Panel id="availability" title={t("datasets.detail.availability")}>
            {quality.checks.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t("datasets.detail.noChecks")}</p>
            ) : (
              <ul className="divide-y text-sm">
                {quality.checks.map((c) => (
                  <li key={c.id} className="space-y-1 py-2">
                    <p className="flex flex-wrap items-center gap-2">
                      <Badge variant={c.status === "AVAILABLE" ? "default" : "warning"}>{enums(`AvailabilityStatus.${c.status}`)}</Badge>
                      {c.httpStatus ? <span className="font-mono text-xs">{c.httpStatus}</span> : null}
                      <span className="text-muted-foreground">{dateTime(c.checkedAt)}</span>
                    </p>
                    <p className="break-all text-muted-foreground">{c.url}</p>
                  </li>
                ))}
              </ul>
            )}
            {quality.availabilityPending ? <p className="text-sm text-muted-foreground">{t("datasets.detail.checkPending")}</p> : null}
            {canRun && !quality.availabilityPending ? (
              <form action={availabilityCheckAction}>
                <input type="hidden" name="id" value={d.id} />
                <input type="hidden" name="locale" value={locale} />
                <button type="submit" className={buttonVariants({ variant: "outline" })}>
                  {t("datasets.detail.checkAvailability")}
                </button>
              </form>
            ) : null}
          </Panel>

          {canRun ? (
            <Panel id="finding" title={t("datasets.detail.finding")}>
              <form action={manualFindingAction} className="space-y-3">
                <input type="hidden" name="id" value={d.id} />
                <input type="hidden" name="locale" value={locale} />
                <p id="finding-hint" className="text-sm text-muted-foreground">
                  {t("datasets.detail.findingHint")}
                </p>
                <label className="block text-sm">
                  <span className="font-medium">{t("datasets.detail.findingOutcome")}</span>
                  <select name="outcome" defaultValue="PASS" className={`${inputClass} h-10`}>
                    {MANUAL_OUTCOMES.map((o) => (
                      <option key={o} value={o}>
                        {enums(`ValidationOutcome.${o}`)}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block text-sm">
                  <span className="font-medium">{t("datasets.detail.findingNote")}</span>
                  <textarea
                    name="note"
                    required
                    minLength={10}
                    maxLength={2000}
                    rows={3}
                    className={`${inputClass} py-2`}
                    aria-describedby="finding-hint"
                  />
                </label>
                <button type="submit" className={buttonVariants({ variant: "outline" })}>
                  {t("datasets.detail.recordFinding")}
                </button>
              </form>
            </Panel>
          ) : null}
        </div>
      ) : null}

      <Panel id="distributions" title={t("datasets.detail.distributions")}>
        {d.distributions.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("datasets.detail.noDistributions")}</p>
        ) : (
          <ul className="divide-y text-sm">
            {d.distributions.map((x) => (
              <li key={x.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span className="min-w-0 break-all">
                  {x.title} <span className="text-muted-foreground">({x.format ?? "—"})</span>
                </span>
                <span className="flex gap-2">
                  {x.storageKey ? <Badge variant="outline">{t("datasets.detail.hosted")}</Badge> : null}
                  <Badge variant="muted">{enums(`AvailabilityStatus.${x.availabilityStatus}`)}</Badge>
                </span>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel id="verification" title={t("datasets.detail.verification")}>
          {d.verificationRecords.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("datasets.detail.noVerification")}</p>
          ) : (
            <ol className="space-y-3 text-sm">
              {d.verificationRecords.map((r) => (
                <li key={r.id}>
                  <p className="font-medium">
                    {r.previousLevel
                      ? t("datasets.detail.levelChange", {
                          previous: enums(`VerificationLevel.${r.previousLevel}`),
                          level: enums(`VerificationLevel.${r.level}`),
                        })
                      : t("datasets.detail.levelSet", { level: enums(`VerificationLevel.${r.level}`) })}
                  </p>
                  <p className="text-muted-foreground">
                    {r.reviewer.name} · {date(r.createdAt)}
                  </p>
                  <p className="whitespace-pre-line">{r.rationale}</p>
                </li>
              ))}
            </ol>
          )}
        </Panel>
        <Panel id="history" title={t("datasets.detail.versions")}>
          <ul className="space-y-1 text-sm">
            {d.versions.map((v) => (
              <li key={v.id}>
                {v.version} · {date(v.publishedAt)}
                {v.submissionId ? (
                  <>
                    {" "}
                    ·{" "}
                    <Link
                      href={`/admin/submissions/${v.submissionId}`}
                      className="inline-flex min-h-6 items-center text-primary hover:underline"
                    >
                      {t("datasets.detail.submissions")}
                    </Link>
                  </>
                ) : null}
              </li>
            ))}
          </ul>
        </Panel>
      </div>
    </div>
  );
}
