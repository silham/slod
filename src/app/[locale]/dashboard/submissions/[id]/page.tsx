import Image from "next/image";
import { IMAGE_HEIGHT, IMAGE_WIDTH, storedImageSrc } from "@/lib/images";
import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getFormatter, getTranslations, setRequestLocale } from "next-intl/server";
import { getPathname, Link } from "@/i18n/navigation";
import { asLocale, type Locale } from "@/i18n/routing";
import { codeText, hasCode } from "@/i18n/codes";
import { SubmissionStatusBadge } from "@/components/dashboard/submission-status-badge";
import { SubmissionProgress } from "@/components/dashboard/submission-progress";
import { buttonVariants } from "@/components/ui/button";
import { requirePageAccess } from "@/server/authz";
import { getOwnSubmission, getSubmissionTimeline, submissionTitle } from "@/server/modules/contributions/service";
import { isEditable } from "@/server/modules/contributions/state";

/** Proposal fields shown in the summary, in order. Labels come from Submit.fields. */
const DATASET_SUMMARY = [
  "title",
  "summary",
  "licenseId",
  "licenseName",
  "keywords",
  "issuedDate",
  "temporalStart",
  "temporalEnd",
  "geographicCoverage",
];
const SUGGESTION_SUMMARY = ["institutionName", "institutionWebsite", "publicationTitle", "publicationUrl", "publicationYear", "notes"];

/** Private, per-request page: navigation is blocking by design, like other dynamic-segment routes. */
export const instant = false;

export async function generateMetadata({ params }: PageProps<"/[locale]/dashboard/submissions/[id]">): Promise<Metadata> {
  const t = await getTranslations({ locale: asLocale((await params).locale), namespace: "Dashboard.submission" });
  return { title: t("title"), robots: { index: false, follow: false } };
}

export default async function SubmissionDetailPage({ params, searchParams }: PageProps<"/[locale]/dashboard/submissions/[id]">) {
  const { locale: raw, id } = await params;
  const locale = asLocale(raw);
  setRequestLocale(locale);
  return (
    <Suspense fallback={<div className="h-64 animate-pulse rounded-md bg-muted" aria-hidden="true" />}>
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
  searchParams: PageProps<"/[locale]/dashboard/submissions/[id]">["searchParams"];
}) {
  const actor = await requirePageAccess("dashboard.view", {
    returnTo: getPathname({ href: `/dashboard/submissions/${id}`, locale }),
    locale,
  });
  const submission = await getOwnSubmission(actor, id);
  if (!submission) notFound();
  const timeline = await getSubmissionTimeline(actor, submission.id);
  const { submitted } = await searchParams;

  const t = await getTranslations({ locale, namespace: "Dashboard" });
  const submitT = await getTranslations({ locale, namespace: "Submit" });
  const fieldsT = await getTranslations({ locale, namespace: "Submit.fields" });
  const errorsT = await getTranslations({ locale, namespace: "Submit.errors" });
  const enums = await getTranslations({ locale, namespace: "Enums" });
  const format = await getFormatter({ locale });

  const title =
    submission.kind === "UPDATE" && submission.dataset ? submission.dataset.title : (submissionTitle(submission) ?? t("untitled"));
  const proposal = (submission.proposedMetadata ?? {}) as Record<string, unknown>;
  const keys = submission.type === "GOVERNMENT_SOURCE" ? SUGGESTION_SUMMARY : DATASET_SUMMARY;
  const summary = keys
    .map((key) => {
      const value = proposal[key];
      const text = Array.isArray(value)
        ? value.filter((v) => typeof v === "string").join(", ")
        : typeof value === "string" || typeof value === "number"
          ? String(value)
          : "";
      return { key, text };
    })
    .filter((row) => row.text && hasCode(fieldsT, row.key));

  return (
    <div className="space-y-8">
      <div>
        <Link href="/dashboard/submissions" className="text-sm text-primary hover:underline">
          {t("submission.backToList")}
        </Link>
        <div className="mt-3 flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-sm text-muted-foreground">
              {enums(`SubmissionType.${submission.type}`)}
              {submission.kind === "UPDATE" ? ` · ${enums("SubmissionKind.UPDATE")}` : ""}
            </p>
            <h1 className="heading-serif mt-1 text-2xl sm:text-3xl">{title}</h1>
          </div>
          <SubmissionStatusBadge status={submission.status} />
        </div>
      </div>

      <SubmissionProgress
        status={submission.status}
        inspectionStatus={submission.repositoryUrl ? submission.inspectionStatus : null}
        fileStatuses={submission.files.map((f) => f.status)}
      />

      {submitted === "1" && submission.status === "SUBMITTED" ? (
        <p role="status" className="rounded-md border border-primary/30 bg-secondary p-4 text-sm text-secondary-foreground">
          {submitT("submitted")}
        </p>
      ) : null}

      {submission.decisionNote ? (
        <div role="note" className="rounded-md border border-warning/30 bg-warning-surface p-4 text-sm text-warning">
          <p className="font-medium">{t("submission.noteFromReviewer")}</p>
          <p className="mt-1 whitespace-pre-line">{submission.decisionNote}</p>
        </div>
      ) : null}

      <div className="flex flex-wrap gap-3">
        {isEditable(submission.status) ? (
          <Link href={`/submit/${submission.id}`} className={buttonVariants()}>
            {t("submission.edit")}
          </Link>
        ) : null}
        {submission.status === "APPROVED" && submission.dataset ? (
          <Link href={`/datasets/${submission.dataset.slug}`} className={buttonVariants({ variant: "outline" })}>
            {t("submission.published")}
          </Link>
        ) : null}
      </div>

      <section aria-labelledby="timeline-heading">
        <h2 id="timeline-heading" className="heading-serif border-b pb-2 text-xl">
          {t("submission.timeline")}
        </h2>
        <ol className="mt-4 space-y-3 border-l pl-5">
          {timeline.map((e, i) => (
            <li key={`${e.event}-${i}`} className="relative text-sm">
              <span className="absolute top-1.5 -left-[1.42rem] size-2.5 rounded-full border-2 border-card bg-primary" aria-hidden="true" />
              <p className="font-medium">{t(`submission.events.${e.event}`)}</p>
              <p className="text-muted-foreground">
                <time dateTime={e.at.toISOString()}>{format.dateTime(e.at, { dateStyle: "medium", timeStyle: "short" })}</time>
              </p>
            </li>
          ))}
        </ol>
      </section>

      <section aria-labelledby="proposal-heading" className="space-y-4">
        <h2 id="proposal-heading" className="heading-serif border-b pb-2 text-xl">
          {t("submission.proposal")}
        </h2>
        {submission.imageKey ? (
          <figure className="max-w-xs space-y-1">
            <Image
              src={storedImageSrc(submission.imageKey)}
              alt=""
              width={IMAGE_WIDTH}
              height={IMAGE_HEIGHT}
              unoptimized
              className="aspect-video w-full rounded-md border bg-muted object-cover"
            />
            <figcaption className="text-xs text-muted-foreground">{submitT("image.proposed")}</figcaption>
          </figure>
        ) : null}
        {submission.repositoryUrl ? (
          <p className="text-sm">
            <span className="font-medium">{t("submission.repository")}: </span>
            <span className="break-all">{submission.repositoryUrl}</span>
          </p>
        ) : null}
        {summary.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("submission.noProposal")}</p>
        ) : (
          <dl className="grid gap-x-6 gap-y-3 rounded-md border bg-card p-5 text-sm sm:grid-cols-[12rem_1fr]">
            {summary.map((row) => (
              <div key={row.key} className="contents">
                <dt className="font-medium text-muted-foreground">{codeText(fieldsT, row.key, "title")}</dt>
                <dd className="break-words whitespace-pre-line">{row.text}</dd>
              </div>
            ))}
          </dl>
        )}
        {submission.files.length > 0 ? (
          <div>
            <h3 className="text-sm font-semibold">{t("submission.files")}</h3>
            <ul className="mt-2 divide-y rounded-md border bg-card text-sm">
              {submission.files.map((f) => (
                <li key={f.id} className="flex flex-wrap items-center justify-between gap-2 p-3">
                  <span className="truncate">{f.originalName}</span>
                  <span className="text-xs text-muted-foreground">
                    {enums(`FileStatus.${f.status}`)}
                    {f.status === "REJECTED" ? ` · ${codeText(errorsT, f.rejectionReason, "generic")}` : ""}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </section>
    </div>
  );
}
