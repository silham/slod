import Image from "next/image";
import { IMAGE_HEIGHT, IMAGE_WIDTH, storedImageSrc } from "@/lib/images";
import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getFormatter, getTranslations, setRequestLocale } from "next-intl/server";
import { getPathname, Link } from "@/i18n/navigation";
import { asLocale, type Locale } from "@/i18n/routing";
import { codeText, hasCode } from "@/i18n/codes";
import { DecisionForm } from "@/components/admin/decision-form";
import { ProposalDiff, ProposalFields } from "@/components/admin/proposal-view";
import { Badge } from "@/components/ui/badge";
import { ScrollRegion } from "@/components/catalogue/scroll-region";
import { buttonVariants } from "@/components/ui/button";
import { requirePageAccess } from "@/server/authz";
import { startReviewAction } from "@/server/actions/review";
import { summarizeRetrieved } from "@/server/modules/contributions/editor-values";
import { checklistFor } from "@/server/modules/review/checklist";
import { canApprove } from "@/server/modules/review/decide";
import { getReviewSubmission, listPublicSourceOptions, type ReviewView } from "@/server/modules/review/queue";

/** Private, per-request page. */
export const instant = false;

export async function generateMetadata({ params }: PageProps<"/[locale]/admin/submissions/[id]">): Promise<Metadata> {
  const t = await getTranslations({ locale: asLocale((await params).locale), namespace: "Admin.review" });
  return { title: t("title"), robots: { index: false, follow: false } };
}

export default async function ReviewPage({ params, searchParams }: PageProps<"/[locale]/admin/submissions/[id]">) {
  const { locale: raw, id } = await params;
  const locale = asLocale(raw);
  setRequestLocale(locale);
  return (
    <Suspense fallback={<div className="h-96 animate-pulse rounded-md bg-muted" aria-hidden="true" />}>
      <Review locale={locale} id={id} searchParams={searchParams} />
    </Suspense>
  );
}

function Section({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  return (
    <section aria-labelledby={`${id}-heading`} className="space-y-3">
      <h2 id={`${id}-heading`} className="heading-serif text-xl">
        {title}
      </h2>
      {children}
    </section>
  );
}

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

async function Review({
  locale,
  id,
  searchParams,
}: {
  locale: Locale;
  id: string;
  searchParams: PageProps<"/[locale]/admin/submissions/[id]">["searchParams"];
}) {
  const actor = await requirePageAccess("submission.review", {
    returnTo: getPathname({ href: `/admin/submissions/${id}`, locale }),
    locale,
  });
  const view = await getReviewSubmission(actor, id);
  if (!view) notFound();
  const s = view.submission;
  const sp = await searchParams;
  const decided = one(sp.decided);
  const error = one(sp.error);

  const t = await getTranslations({ locale, namespace: "Admin.review" });
  const enums = await getTranslations({ locale, namespace: "Enums" });
  const errorsT = await getTranslations({ locale, namespace: "Submit.errors" });
  const format = await getFormatter({ locale });

  const isSuggestion = s.type === "GOVERNMENT_SOURCE";
  const approver = canApprove(actor, s.type);
  const decidable = view.reviewable && !view.mine;
  const needsSourceList = decidable && approver && view.resolution.some((r) => r.needsSource);
  const sourceOptions = needsSourceList ? await listPublicSourceOptions(actor) : [];
  const names = { categoryNames: view.categoryNames, sourceNames: view.sourceNames };
  const title = view.title ?? t("title");
  const profile = s.submitter.profile;

  return (
    <div className="space-y-10">
      <div>
        <Link href="/admin/submissions" className="text-sm text-primary hover:underline">
          {t("back")}
        </Link>
        <div className="mt-3 flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="text-sm text-muted-foreground">
              {enums(`SubmissionType.${s.type}`)}
              {s.kind === "UPDATE" ? ` · ${enums("SubmissionKind.UPDATE")}` : ""}
            </p>
            <h1 className="heading-serif mt-1 text-2xl break-words sm:text-3xl">{title}</h1>
            {s.kind === "UPDATE" && s.dataset ? (
              <p className="mt-1 text-sm">
                {t("updateOf", { title: s.dataset.title })}{" "}
                <Link href={`/datasets/${s.dataset.slug}`} className="text-primary hover:underline">
                  ({s.dataset.slug})
                </Link>
              </p>
            ) : null}
            <p className="mt-2 text-sm text-muted-foreground">
              {t("submittedBy", { name: profile ? `${s.submitter.name} (@${profile.username})` : s.submitter.name })}
              {profile?.affiliationText
                ? ` · ${t(profile.affiliationVerifiedAt ? "affiliationVerified" : "affiliationUnverified", { affiliation: profile.affiliationText })}`
                : ""}
              {s.submittedAt
                ? ` · ${t("submittedOn", { date: format.dateTime(s.submittedAt, { dateStyle: "medium", timeStyle: "short" }) })}`
                : ""}
            </p>
          </div>
          <Badge variant={s.status === "NEEDS_CHANGES" ? "warning" : s.status === "APPROVED" ? "primary" : "muted"}>
            {enums(`SubmissionStatus.${s.status}`)}
          </Badge>
        </div>
      </div>

      {decided && hasCode(t, `decided.${decided}`) ? (
        <p role="status" className="rounded-md bg-primary/10 p-4 text-sm text-primary">
          {t(`decided.${decided}` as never)}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
          {codeText(errorsT, error, "generic")}
        </p>
      ) : null}
      {view.mine ? <p className="rounded-md bg-warning-surface p-4 text-sm text-warning">{t("ownNotice")}</p> : null}

      <div className="flex flex-wrap gap-3">
        {s.status === "APPROVED" && s.dataset ? (
          <Link href={`/datasets/${s.dataset.slug}`} className={buttonVariants({ variant: "outline" })}>
            {t("viewDataset")}
          </Link>
        ) : null}
        {s.status === "SUBMITTED" && !view.mine ? (
          <form action={startReviewAction} className="flex items-center gap-3">
            <input type="hidden" name="id" value={s.id} />
            <input type="hidden" name="locale" value={locale} />
            <button type="submit" className={buttonVariants({ variant: "outline" })}>
              {t("startReview")}
            </button>
            <span className="text-xs text-muted-foreground">{t("startReviewHint")}</span>
          </form>
        ) : null}
      </div>

      {s.decisionNote ? (
        <div className="rounded-md border p-4 text-sm">
          <p className="font-medium">{t("reviews.public")}</p>
          <p className="mt-1 whitespace-pre-line">{s.decisionNote}</p>
        </div>
      ) : null}

      {isSuggestion ? <SuggestionSection view={view} locale={locale} /> : <DatasetSections view={view} locale={locale} names={names} />}

      <SimilarSection view={view} locale={locale} />
      <ReviewsSection view={view} locale={locale} />
      <HistorySection view={view} locale={locale} />

      {decidable ? (
        <Section id="decision" title={t("sections.decision")}>
          <DecisionForm
            id={s.id}
            locale={locale}
            checklist={checklistFor(s.type)}
            isDataset={!isSuggestion}
            isUpdate={s.kind === "UPDATE"}
            canApprove={approver}
            resolution={view.resolution.map((r) => ({
              index: r.index,
              needsSource: r.needsSource,
              needsPublicationType: r.needsPublicationType,
              name: r.ref.name ?? null,
              url: r.ref.url ?? null,
              publicationTitle: r.ref.publicationTitle ?? null,
              publicationUrl: r.ref.publicationUrl ?? null,
            }))}
            sourceOptions={sourceOptions}
          />
        </Section>
      ) : null}
    </div>
  );
}

async function DatasetSections({
  view,
  locale,
  names,
}: {
  view: ReviewView;
  locale: Locale;
  names: { categoryNames: Record<string, string>; sourceNames: Record<string, string> };
}) {
  const s = view.submission;
  const t = await getTranslations({ locale, namespace: "Admin.review" });
  const enums = await getTranslations({ locale, namespace: "Enums" });
  const errorsT = await getTranslations({ locale, namespace: "Submit.errors" });
  const format = await getFormatter({ locale });
  const retrieved = s.inspectedUrl === s.repositoryUrl ? summarizeRetrieved(s.retrievedMetadata) : null;
  const proposal = view.proposal;

  return (
    <>
      {s.repositoryUrl ? (
        <Section id="repository" title={t("sections.repository")}>
          <dl className="grid gap-2 rounded-md border bg-card p-4 text-sm sm:grid-cols-[12rem_1fr]">
            <dt className="font-medium">{t("repository.url")}</dt>
            <dd className="break-all">
              <a href={s.repositoryUrl} target="_blank" rel="noopener noreferrer nofollow" className="text-primary hover:underline">
                {s.repositoryUrl}
              </a>
            </dd>
            {s.detectedProvider ? (
              <>
                <dt className="font-medium">{t("repository.provider")}</dt>
                <dd>{enums(`HostingProvider.${s.detectedProvider}`)}</dd>
              </>
            ) : null}
            <dt className="font-medium">{t("repository.inspection")}</dt>
            <dd>
              {s.inspectionStatus ? t(`inspectionStatus.${s.inspectionStatus}`) : t("repository.notInspected")}
              {s.inspectionStatus === "FAILED" && s.inspectionError ? ` · ${codeText(errorsT, s.inspectionError, "generic")}` : ""}
              {s.inspectedUrl && s.inspectedUrl !== s.repositoryUrl ? ` · ${t("repository.inspectedFor")}` : ""}
              {retrieved ? ` · ${t("repository.files", { count: retrieved.fileCount })}` : ""}
              {retrieved?.licenseHint ? (
                <span className="block text-muted-foreground">{t("repository.licenseHint", { license: retrieved.licenseHint })}</span>
              ) : null}
            </dd>
          </dl>
        </Section>
      ) : null}

      {s.imageKey ? (
        <Section id="image" title={t("sections.image")}>
          <Image
            src={storedImageSrc(s.imageKey)}
            alt={t("imageAlt")}
            width={IMAGE_WIDTH}
            height={IMAGE_HEIGHT}
            unoptimized
            className="aspect-video w-full max-w-sm rounded-md border bg-muted object-cover"
          />
          <p className="mt-2 text-sm text-muted-foreground">{t("imageHint")}</p>
        </Section>
      ) : null}

      {s.type === "DIRECT_UPLOAD" ? (
        <Section id="files" title={t("sections.files")}>
          {s.files.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("files.none")}</p>
          ) : (
            <ul className="divide-y rounded-md border bg-card text-sm">
              {s.files.map((f) => {
                const report = (f.report ?? {}) as { rowCount?: unknown; columns?: unknown };
                const rows = typeof report.rowCount === "number" ? report.rowCount : null;
                const cols = Array.isArray(report.columns) ? report.columns.length : null;
                return (
                  <li key={f.id} className="flex flex-wrap items-center justify-between gap-2 p-3">
                    <div className="min-w-0">
                      <p className="font-medium break-all">{f.originalName}</p>
                      <p className="text-xs text-muted-foreground">
                        {format.number(Number(f.byteSize) / 1024, { maximumFractionDigits: 1 })} KB
                        {f.detectedMimeType ? ` · ${f.detectedMimeType}` : ""}
                        {rows !== null ? ` · ${t("files.rows", { count: rows })}` : ""}
                        {cols !== null ? ` · ${t("files.columns", { count: cols })}` : ""}
                        {f.status === "REJECTED" && f.rejectionReason
                          ? ` · ${t("files.rejected", { reason: codeText(errorsT, f.rejectionReason, "generic") })}`
                          : ""}
                      </p>
                    </div>
                    <Badge variant={f.status === "ACCEPTED" ? "primary" : f.status === "REJECTED" ? "warning" : "muted"}>
                      {enums(`FileStatus.${f.status}`)}
                    </Badge>
                  </li>
                );
              })}
            </ul>
          )}
        </Section>
      ) : null}

      {proposal ? (
        s.kind === "UPDATE" && view.current ? (
          <Section id="changes" title={t("sections.changes")}>
            <ProposalDiff current={view.current} proposal={proposal} locale={locale} names={names} />
          </Section>
        ) : (
          <Section id="proposal" title={t("sections.proposal")}>
            <ProposalFields proposal={proposal} locale={locale} names={names} />
          </Section>
        )
      ) : null}

      {proposal ? (
        <Section id="sources" title={t("sections.sources")}>
          {proposal.sources?.length ? (
            <ul className="space-y-2 text-sm">
              {proposal.sources.map((ref, i) => (
                <li key={i} className="rounded-md border bg-card p-3">
                  <p className="font-medium">
                    {ref.sourceId
                      ? (names.sourceNames[ref.sourceId] ?? ref.sourceId)
                      : t("sources.freeText", { name: ref.name ?? t("decisionForm.noName") })}
                  </p>
                  {ref.url ? <p className="break-all text-muted-foreground">{ref.url}</p> : null}
                  {ref.publicationTitle || ref.publicationUrl ? (
                    <p>
                      {t("sources.publication", { title: ref.publicationTitle ?? ref.publicationUrl ?? "" })}
                      {ref.publicationUrl ? (
                        <>
                          {" "}
                          <a
                            href={ref.publicationUrl}
                            target="_blank"
                            rel="noopener noreferrer nofollow"
                            className="break-all text-primary hover:underline"
                          >
                            {ref.publicationUrl}
                          </a>
                        </>
                      ) : null}
                    </p>
                  ) : null}
                  {ref.pageReference ? <p className="text-muted-foreground">{t("sources.page", { page: ref.pageReference })}</p> : null}
                  {ref.tableReference ? <p className="text-muted-foreground">{t("sources.table", { table: ref.tableReference })}</p> : null}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">
              {proposal.originalSourceNotApplicable ? t("sources.notApplicable") : t("sources.none")}
            </p>
          )}
        </Section>
      ) : null}

      {proposal?.dataDictionary?.length ? (
        <Section id="dictionary" title={t("sections.dictionary")}>
          <p className="text-sm text-muted-foreground">{t("dictionary.count", { count: proposal.dataDictionary.length })}</p>
          <ScrollRegion label={t("sections.dictionary")} className="rounded-md border bg-card">
            <table className="w-full text-left text-sm">
              <thead className="border-b bg-muted/50">
                <tr>
                  <th scope="col" className="p-2 font-medium">
                    {t("dictionary.name")}
                  </th>
                  <th scope="col" className="p-2 font-medium">
                    {t("dictionary.type")}
                  </th>
                  <th scope="col" className="p-2 font-medium">
                    {t("dictionary.description")}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {proposal.dataDictionary.slice(0, 200).map((f, i) => (
                  <tr key={i}>
                    <td className="p-2 font-mono text-xs">{f.name}</td>
                    <td className="p-2">{f.type ?? ""}</td>
                    <td className="p-2">{f.description ?? ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ScrollRegion>
        </Section>
      ) : null}
    </>
  );
}

async function SuggestionSection({ view, locale }: { view: ReviewView; locale: Locale }) {
  const t = await getTranslations({ locale, namespace: "Admin.review" });
  const fieldsT = await getTranslations({ locale, namespace: "Submit.fields" });
  const enums = await getTranslations({ locale, namespace: "Enums" });
  const p = view.suggestion;
  if (!p) return null;
  const rows: [string, string | undefined][] = [
    [fieldsT("kind"), p.kind ? enums(`SuggestionKind.${p.kind}`) : undefined],
    [fieldsT("existingSourceId"), p.existingSourceId ? (view.sourceNames[p.existingSourceId] ?? p.existingSourceId) : undefined],
    [fieldsT("institutionName"), p.institutionName],
    [fieldsT("institutionAcronym"), p.institutionAcronym],
    [fieldsT("institutionWebsite"), p.institutionWebsite],
    [fieldsT("institutionType"), p.institutionType ? enums(`InstitutionType.${p.institutionType}`) : undefined],
    [fieldsT("publicationTitle"), p.publicationTitle],
    [fieldsT("publicationUrl"), p.publicationUrl],
    [fieldsT("publicationType"), p.publicationType ? enums(`PublicationType.${p.publicationType}`) : undefined],
    [fieldsT("publicationYear"), p.publicationYear ? String(p.publicationYear) : undefined],
    [fieldsT("notes"), p.notes],
  ];
  return (
    <Section id="suggestion" title={t("sections.suggestion")}>
      <dl className="divide-y rounded-md border bg-card text-sm">
        {rows
          .filter(([, v]) => v)
          .map(([label, v]) => (
            <div key={label} className="grid gap-1 p-3 sm:grid-cols-[12rem_1fr] sm:gap-4">
              <dt className="font-medium">{label}</dt>
              <dd className="break-words whitespace-pre-line">{v}</dd>
            </div>
          ))}
      </dl>
    </Section>
  );
}

async function SimilarSection({ view, locale }: { view: ReviewView; locale: Locale }) {
  const t = await getTranslations({ locale, namespace: "Admin.review" });
  const none = view.similarDatasets.length === 0 && view.similarSources.length === 0;
  return (
    <Section id="similar" title={t("sections.similar")}>
      {none ? <p className="text-sm text-muted-foreground">{t("similar.none")}</p> : null}
      {view.similarDatasets.length ? (
        <div className="text-sm">
          <p className="font-medium">{t("similar.datasets")}</p>
          <ul className="mt-1 list-inside list-disc">
            {view.similarDatasets.map((d) => (
              <li key={d.slug}>
                {d.publicationStatus === "PUBLISHED" ? (
                  <Link href={`/datasets/${d.slug}`} className="inline-flex min-h-6 items-center text-primary hover:underline">
                    {d.title}
                  </Link>
                ) : (
                  <span>
                    {d.title} ({t("similar.archived")})
                  </span>
                )}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {view.similarSources.length ? (
        <div className="text-sm">
          <p className="font-medium">{t("similar.sources")}</p>
          <ul className="mt-1 list-inside list-disc">
            {view.similarSources.map((s) => (
              <li key={s.slug}>
                {s.isPublic ? (
                  <Link href={`/sources/${s.slug}`} className="inline-flex min-h-6 items-center text-primary hover:underline">
                    {s.name}
                  </Link>
                ) : (
                  <span>
                    {s.name} ({t("similar.private")})
                  </span>
                )}
                {s.acronym ? ` (${s.acronym})` : ""}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </Section>
  );
}

async function ReviewsSection({ view, locale }: { view: ReviewView; locale: Locale }) {
  const t = await getTranslations({ locale, namespace: "Admin.review" });
  const enums = await getTranslations({ locale, namespace: "Enums" });
  const format = await getFormatter({ locale });
  const reviews = view.submission.reviews;
  return (
    <Section id="reviews" title={t("sections.reviews")}>
      {reviews.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("reviews.none")}</p>
      ) : (
        <ol className="space-y-3">
          {reviews.map((r) => (
            <li key={r.id} className="space-y-2 rounded-md border bg-card p-4 text-sm">
              <p className="flex flex-wrap items-center gap-2">
                <Badge variant="outline">{enums(`ReviewDecision.${r.decision}`)}</Badge>
                <span className="text-muted-foreground">
                  {t("reviews.by", {
                    name: r.reviewer.name,
                    date: format.dateTime(r.createdAt, { dateStyle: "medium", timeStyle: "short" }),
                  })}
                </span>
                {r.verificationLevel ? <Badge variant="muted">{enums(`VerificationLevel.${r.verificationLevel}`)}</Badge> : null}
              </p>
              {r.publicNote ? (
                <div>
                  <p className="font-medium">{t("reviews.public")}</p>
                  <p className="whitespace-pre-line">{r.publicNote}</p>
                </div>
              ) : null}
              {r.internalNote ? (
                <div className="rounded-md bg-muted p-3">
                  <p className="font-medium">{t("reviews.internal")}</p>
                  <p className="whitespace-pre-line">{r.internalNote}</p>
                </div>
              ) : null}
            </li>
          ))}
        </ol>
      )}
    </Section>
  );
}

async function HistorySection({ view, locale }: { view: ReviewView; locale: Locale }) {
  const t = await getTranslations({ locale, namespace: "Admin" });
  const format = await getFormatter({ locale });
  return (
    <Section id="history" title={t("review.sections.history")}>
      {view.history.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("review.history.none")}</p>
      ) : (
        <ol className="space-y-2 border-l pl-5 text-sm">
          {view.history.map((h, i) => (
            <li key={i}>
              <span className="font-medium">
                {hasCode(t, `audit.actions.${h.action}`) ? t(`audit.actions.${h.action}` as never) : h.action}
              </span>
              <span className="text-muted-foreground">
                {" "}
                · {h.actor ?? t("review.history.unknownActor")} ·{" "}
                <time dateTime={h.at.toISOString()}>{format.dateTime(h.at, { dateStyle: "medium", timeStyle: "short" })}</time>
              </span>
            </li>
          ))}
        </ol>
      )}
    </Section>
  );
}
