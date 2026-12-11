import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { getPathname, redirect } from "@/i18n/navigation";
import { asLocale, type Locale } from "@/i18n/routing";
import { DeleteDraftButton } from "@/components/submit/delete-draft";
import { ImageField } from "@/components/images/image-field";
import { FilesPanel } from "@/components/submit/files-panel";
import { RepositoryPanel } from "@/components/submit/repository-panel";
import { SubmissionEditor } from "@/components/submit/submission-editor";
import { SubmissionWizard } from "@/components/submit/submission-wizard";
import { datasetImageSrc } from "@/lib/images";
import { requirePageAccess } from "@/server/authz";
import { db } from "@/server/db";
import {
  datasetEditorValues,
  linkRows,
  sourceRows,
  suggestionEditorValues,
  summarizeRetrieved,
} from "@/server/modules/contributions/editor-values";
import { turnstileSiteKey } from "@/server/lib/turnstile";
import { getSubmissionFormOptions } from "@/server/modules/contributions/options";
import { datasetDraftSchema, suggestionDraftSchema } from "@/server/modules/contributions/schemas";
import { getOwnSubmission } from "@/server/modules/contributions/service";
import { isDeletable, isEditable } from "@/server/modules/contributions/state";
import { uploadLimits } from "@/server/lib/storage";

/** Private, per-request page: navigation is blocking by design, like other dynamic-segment routes. */
export const instant = false;

export async function generateMetadata({ params }: PageProps<"/[locale]/submit/[id]">): Promise<Metadata> {
  const t = await getTranslations({ locale: asLocale((await params).locale), namespace: "Submit" });
  return { title: t("editTitleNew"), robots: { index: false, follow: false } };
}

export default async function SubmissionEditPage({ params }: PageProps<"/[locale]/submit/[id]">) {
  const { locale: rawLocale, id } = await params;
  const locale = asLocale(rawLocale);
  setRequestLocale(locale);
  return (
    <div className="container-page max-w-4xl py-10">
      <Suspense fallback={<div className="h-96 animate-pulse rounded-md bg-muted" aria-hidden="true" />}>
        <Editor locale={locale} id={id} />
      </Suspense>
    </div>
  );
}

async function Editor({ locale, id }: { locale: Locale; id: string }) {
  const actor = await requirePageAccess("dashboard.view", { returnTo: getPathname({ href: `/submit/${id}`, locale }), locale });
  const submission = await getOwnSubmission(actor, id);
  if (!submission) notFound();
  if (!isEditable(submission.status)) redirect({ href: `/dashboard/submissions/${submission.id}`, locale });

  const t = await getTranslations({ locale, namespace: "Submit" });
  const enums = await getTranslations({ locale, namespace: "Enums" });
  const options = await getSubmissionFormOptions();

  const retrieved = submission.inspectionStatus === "SUCCEEDED" ? summarizeRetrieved(submission.retrievedMetadata) : null;

  const heading =
    submission.kind === "UPDATE" && submission.dataset
      ? t("editTitleUpdate", { title: submission.dataset.title })
      : t(`types.${submission.type}.title`);

  const notices = (
    <>
      {submission.kind === "UPDATE" ? (
        <p role="note" className="rounded-md bg-muted p-4 text-sm">
          {t("updateNotice")}
        </p>
      ) : null}
      {submission.status === "NEEDS_CHANGES" && submission.decisionNote ? (
        <div role="note" className="rounded-md bg-warning-surface p-4 text-sm text-warning">
          <p className="font-medium">{t("needsChangesNotice")}</p>
          <p className="mt-1 whitespace-pre-line">{submission.decisionNote}</p>
        </div>
      ) : null}
      {!actor.emailVerified ? (
        <p role="note" className="rounded-md bg-warning-surface p-4 text-sm text-warning">
          {(await getTranslations({ locale, namespace: "Dashboard" }))("emailUnverified")}
        </p>
      ) : null}
    </>
  );

  const header = (
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div>
        <p className="text-sm text-muted-foreground">{enums(`SubmissionStatus.${submission.status}`)}</p>
        <h1 className="heading-serif text-2xl sm:text-3xl">{heading}</h1>
      </div>
      {isDeletable(submission.status, submission.submittedAt) ? <DeleteDraftButton id={submission.id} locale={locale} /> : null}
    </div>
  );

  if (submission.type === "GOVERNMENT_SOURCE") {
    return (
      <div className="space-y-6">
        {header}
        {notices}
        <SubmissionEditor
          turnstileSiteKey={turnstileSiteKey()}
          id={submission.id}
          locale={locale}
          values={suggestionEditorValues(suggestionDraftSchema.catch({}).parse(submission.proposedMetadata ?? {}))}
          options={options}
        />
      </div>
    );
  }

  // Stored drafts were validated on save; parse again so the editor never sees a malformed value.
  const proposal = datasetDraftSchema.catch({}).parse(submission.proposedMetadata ?? {});
  const values = datasetEditorValues(proposal, retrieved);
  // The preview a dataset list would show: this proposal's image, else the live one, else the fallback.
  const ownImage = submission.imageKey;
  const liveImage = submission.dataset?.imageKey ?? null;
  const categoryImage =
    !ownImage && !liveImage && proposal.categoryId
      ? ((await db.category.findUnique({ where: { id: proposal.categoryId }, select: { imageKey: true } }))?.imageKey ?? null)
      : null;
  const imageSrc = datasetImageSrc(submission.dataset?.id ?? submission.id, ownImage ?? liveImage, categoryImage);
  const providerLabel = submission.detectedProvider
    ? enums(`HostingProvider.${submission.detectedProvider}`)
    : enums("HostingProvider.HTTP");
  const licenseSuggestion = retrieved?.licenseHint
    ? { id: retrieved.licenseSuggestion?.id ?? "", name: retrieved.licenseSuggestion?.name ?? "", hint: retrieved.licenseHint }
    : null;
  // Fields the editor filled from the repository rather than from the contributor.
  const retrievedKeys = retrieved
    ? [
        !proposal.title && retrieved.title ? "title" : null,
        !proposal.description && retrieved.description ? "description" : null,
        !proposal.keywords?.length && retrieved.keywords.length ? "keywords" : null,
      ].filter((k): k is string => Boolean(k))
    : [];

  const accepted = submission.files.filter((f) => f.status === "ACCEPTED").length;
  const isRepository = submission.type === "EXTERNAL_REPOSITORY";
  const dataComplete = submission.kind === "UPDATE" || (isRepository ? Boolean(submission.repositoryUrl) : accepted > 0);
  const wizardT = await getTranslations({ locale, namespace: "Submit.wizard" });
  const dataSummary = isRepository ? (submission.repositoryUrl ?? "") : accepted ? wizardT("review.files", { count: accepted }) : "";

  const dataPanel = isRepository ? (
    <RepositoryPanel
      id={submission.id}
      url={submission.repositoryUrl ?? ""}
      providerLabel={providerLabel}
      inspection={{
        status: submission.inspectionStatus,
        error: submission.inspectionError,
        provider: submission.detectedProvider,
        warnings: retrieved?.warnings ?? [],
        fileCount: retrieved?.fileCount ?? 0,
      }}
    />
  ) : (
    <FilesPanel
      id={submission.id}
      maxBytes={uploadLimits().maxBytes}
      files={submission.files.map((f) => ({
        id: f.id,
        name: f.originalName,
        size: Number(f.byteSize),
        status: f.status,
        reason: f.rejectionReason,
        report: f.report,
      }))}
    />
  );

  const imagePanel = (
    <section aria-labelledby="image-heading" className="space-y-3">
      <h3 id="image-heading" className="text-sm font-semibold">
        {t("image.label")}
      </h3>
      <ImageField
        target="submission"
        id={submission.id}
        src={imageSrc}
        isOwn={Boolean(ownImage)}
        note={t(ownImage ? "image.own" : liveImage ? "image.live" : "image.fallback")}
      />
    </section>
  );

  return (
    <div className="space-y-6">
      {header}
      {notices}
      <SubmissionWizard
        turnstileSiteKey={turnstileSiteKey()}
        id={submission.id}
        locale={locale}
        type={submission.type}
        values={values}
        sources={sourceRows(proposal)}
        links={linkRows(proposal)}
        options={options}
        licenseSuggestion={licenseSuggestion}
        retrieved={retrievedKeys.length ? { provider: providerLabel, keys: retrievedKeys } : null}
        dataComplete={dataComplete}
        dataSummary={dataSummary}
        dataPanel={dataPanel}
        imagePanel={imagePanel}
      />
    </div>
  );
}
