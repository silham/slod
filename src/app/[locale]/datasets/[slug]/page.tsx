import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getFormatter, getTranslations, setRequestLocale } from "next-intl/server";
import { AlertTriangle, Check, Circle, ExternalLink, Download, Flag } from "lucide-react";
import { Link, getPathname } from "@/i18n/navigation";
import { asLocale } from "@/i18n/routing";
import { buttonVariants } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { VerificationBadge } from "@/components/catalogue/verification-badge";
import { CopyButton } from "@/components/catalogue/copy-button";
import { Markdown } from "@/components/catalogue/markdown";
import { ViewBeacon } from "@/components/catalogue/view-beacon";
import { ReportProblem } from "@/components/catalogue/report-problem";
import { ScrollRegion } from "@/components/catalogue/scroll-region";
import { absoluteUrl } from "@/lib/site";
import { bibtexCitation, plainTextCitation, type CitationInput } from "@/lib/citation";
import { jsonLdString } from "@/lib/json-ld";
import { formatBytes, formatTemporal } from "@/lib/format";
import { CheckResults, RunSummary } from "@/components/quality/check-results";
import { DatasetList } from "@/components/catalogue/dataset-card";
import { getPrerenderDatasetSlugs, getPublishedDataset, getRelatedDatasets, type DatasetDetail } from "@/server/modules/catalogue/queries";
import type { VerificationLevel } from "@/generated/prisma/enums";
import { parseDataDictionary, parseSamplePreview } from "@/server/modules/catalogue/json-fields";
import { isContributorProfilePublic } from "@/server/modules/catalogue/published";

/**
 * Unknown or archived records get a real HTTP 404 from `src/proxy.ts`, which
 * checks existence and rewrites to the prerendered `/missing` page. The page
 * still calls `notFound()` as a fallback (soft 404 under Cache Components).
 * Navigation is blocking by design (`instant = false`); the data is cached.
 */
export const instant = false;

export async function generateStaticParams() {
  const slugs = await getPrerenderDatasetSlugs();
  // Cache Components requires at least one param; the placeholder 404s.
  return (slugs.length ? slugs : ["__placeholder__"]).map((slug) => ({ slug }));
}

export async function generateMetadata({ params }: PageProps<"/[locale]/datasets/[slug]">): Promise<Metadata> {
  const { locale: rawLocale, slug } = await params;
  const locale = asLocale(rawLocale);
  const dataset = await getPublishedDataset(slug);
  if (!dataset) return {};
  const path = getPathname({ href: `/datasets/${dataset.slug}`, locale });
  return {
    title: dataset.title,
    description: dataset.summary,
    alternates: { canonical: path },
    openGraph: {
      type: "article",
      title: dataset.title,
      description: dataset.summary,
      url: path,
      modifiedTime: dataset.updatedAt.toISOString(),
      publishedTime: dataset.publishedAt.toISOString(),
    },
  };
}

const SECTION_IDS = [
  "overview",
  "distributions",
  "metadata",
  "preview",
  "sources",
  "methodology",
  "dictionary",
  "quality",
  "versions",
  "citation",
] as const;

export default async function DatasetPage({ params }: PageProps<"/[locale]/datasets/[slug]">) {
  const { locale: rawLocale, slug } = await params;
  const locale = asLocale(rawLocale);
  setRequestLocale(locale);

  // Fallback only: src/proxy.ts already turns unknown/archived slugs into a real 404.
  const dataset = await getPublishedDataset(slug);
  if (!dataset) notFound();

  const t = await getTranslations({ locale, namespace: "Dataset" });
  const tEnums = await getTranslations({ locale, namespace: "Enums" });
  const tCommon = await getTranslations({ locale, namespace: "Common" });
  const format = await getFormatter({ locale });

  const canonicalPath = getPathname({
    href: `/datasets/${dataset.slug}`,
    locale,
  });
  const canonicalUrl = absoluteUrl(canonicalPath);
  const date = (d: Date) => format.dateTime(d, { dateStyle: "long", timeZone: "UTC" });
  const publicSources = dataset.sources; // already reduced to public sources by the query
  const authors = [dataset.creatorName ?? dataset.contributor.displayName];
  const citation: CitationInput = {
    slug: dataset.slug,
    title: dataset.title,
    version: dataset.version,
    authors,
    year: dataset.publishedAt.getUTCFullYear(),
    url: canonicalUrl,
    publisherName: t("citation.publisherName"),
    sourceNames: [...new Set(publicSources.map((s) => s.source.name))],
  };
  const plain = plainTextCitation(citation, {
    datasetLabel: t("citation.datasetLabel"),
  });
  const bibtex = bibtexCitation(citation);
  const dictionary = parseDataDictionary(dataset.dataDictionary);
  const preview = parseSamplePreview(dataset.samplePreview);
  const latestRun = dataset.validationRuns[0] ?? null;
  const latestVerification = dataset.verificationRecords[0] ?? null;
  const unavailable = dataset.distributions.some((d) => d.availabilityStatus === "UNAVAILABLE");
  const methodology = [
    ["extraction", dataset.extractionMethod],
    ["transformation", dataset.transformationProcess],
    ["cleaning", dataset.cleaningProcedures],
    ["assumptions", dataset.assumptions],
    ["limitations", dataset.limitations],
    ["knownIssues", dataset.knownIssues],
  ] as const;
  const hasMethodology = methodology.some(([, v]) => v);
  const related = await getRelatedDatasets(dataset.id, dataset.category.slug, 4);
  const formats = [...new Set(dataset.distributions.map((d) => d.format))];
  const temporal = formatTemporal(dataset.temporalStart, dataset.temporalEnd, locale) ?? dataset.temporalCoverageNote;
  const publisher = dataset.publisherName ?? publicSources[0]?.source.name ?? null;

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: jsonLdString(datasetJsonLd(dataset, canonicalUrl)),
        }}
      />
      <ViewBeacon slug={dataset.slug} />

      {/* Header (§6.1) */}
      <div className="border-b bg-card">
        <div className="container-page py-8">
          <nav aria-label="Breadcrumb" className="text-sm text-muted-foreground">
            <ol className="flex flex-wrap items-center gap-1">
              <li>
                <Link href="/datasets" className="hover:underline">
                  {t("breadcrumb")}
                </Link>
              </li>
              <li aria-hidden="true">/</li>
              <li>
                <Link href={`/categories/${dataset.category.slug}`} className="hover:underline">
                  {dataset.category.name}
                </Link>
              </li>
              {dataset.subcategory ? (
                <>
                  <li aria-hidden="true">/</li>
                  <li>
                    <Link href={`/categories/${dataset.subcategory.slug}`} className="hover:underline">
                      {dataset.subcategory.name}
                    </Link>
                  </li>
                </>
              ) : null}
            </ol>
          </nav>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <VerificationBadge level={dataset.verificationLevel} />
            <Badge variant="outline">{t("version", { version: dataset.version })}</Badge>
          </div>
          <h1 className="heading-serif mt-3 max-w-4xl text-3xl sm:text-4xl">{dataset.title}</h1>
          <p className="mt-3 max-w-3xl text-lg text-muted-foreground">{dataset.summary}</p>
          <p className="mt-4 text-sm text-muted-foreground">
            {t("contributedBy")}{" "}
            {isContributorProfilePublic(dataset.contributor) ? (
              <Link href={`/contributors/${dataset.contributor.username}`} className="font-medium text-foreground hover:underline">
                {dataset.contributor.displayName}
              </Link>
            ) : (
              <span className="font-medium text-foreground">{dataset.contributor.displayName}</span>
            )}
            {" · "}
            <time dateTime={dataset.updatedAt.toISOString()}>{t("lastUpdated", { date: date(dataset.updatedAt) })}</time>
          </p>

          {/* Key facts: the reuse essentials at a glance */}
          <section aria-labelledby="facts-heading" className="mt-6 overflow-hidden rounded-md border bg-background">
            <h2 id="facts-heading" className="sr-only">
              {t("keyFacts.heading")}
            </h2>
            <dl className="-mr-px -mb-px grid divide-y sm:grid-cols-2 sm:divide-y-0 lg:grid-cols-4">
              {publisher ? <Fact label={t("keyFacts.publisher")}>{publisher}</Fact> : null}
              <Fact label={t("keyFacts.license")}>
                {dataset.licenseId ? (
                  (dataset.licenseName ?? dataset.licenseId)
                ) : (
                  <span className="text-warning">{t("licenseUnknown")}</span>
                )}
              </Fact>
              {formats.length > 0 ? (
                <Fact label={t("keyFacts.formats")}>
                  <span className="font-mono text-xs">{formats.join(", ")}</span>
                </Fact>
              ) : null}
              {dataset.geographicCoverage ? <Fact label={t("keyFacts.geographic")}>{dataset.geographicCoverage}</Fact> : null}
              {temporal ? <Fact label={t("keyFacts.temporal")}>{temporal}</Fact> : null}
              <Fact label={t("keyFacts.updated")}>
                <time dateTime={dataset.updatedAt.toISOString()} className="font-mono text-xs">
                  {date(dataset.updatedAt)}
                </time>
              </Fact>
              <Fact label={t("keyFacts.version")}>
                <span className="font-mono text-xs">{dataset.version}</span>
              </Fact>
            </dl>
          </section>
        </div>
      </div>

      <div className="container-page grid gap-10 py-8 lg:grid-cols-[1fr_19rem]">
        <div className="min-w-0 space-y-12">
          {unavailable ? (
            <p className="flex gap-2 rounded-md border border-warning/30 bg-warning-surface p-4 text-sm text-warning" role="note">
              <AlertTriangle className="size-5 shrink-0" aria-hidden="true" />
              {t("availabilityNotice")}
            </p>
          ) : null}

          {/* Overview */}
          <DetailSection id="overview" title={t("sections.overview")}>
            <Markdown>{dataset.description}</Markdown>
            {dataset.useCases ? (
              <>
                <h3 className="mt-6 font-semibold">{t("useCases")}</h3>
                <Markdown className="mt-2">{dataset.useCases}</Markdown>
              </>
            ) : null}
            {dataset.tags.length > 0 ? (
              <ul className="mt-6 flex flex-wrap gap-2" aria-label={t("metadata.keywords")}>
                {dataset.tags.map(({ tag }) => (
                  <li key={tag.slug}>
                    <Badge variant="muted">{tag.name}</Badge>
                  </li>
                ))}
              </ul>
            ) : null}
          </DetailSection>

          {/* Distributions (§13.3) */}
          <DetailSection id="distributions" title={t("sections.distributions")}>
            {dataset.distributions.length > 0 ? (
              <ul className="divide-y rounded-md border">
                {dataset.distributions.map((d) => (
                  <li key={d.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
                    <div className="min-w-0">
                      <p className="font-medium">{d.title}</p>
                      <p className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
                        <span>
                          {t("distribution.format")}: <span className="font-mono">{d.format}</span>
                        </span>
                        <span>
                          {t("distribution.host")}: {tEnums(`HostingProvider.${d.hostingProvider}`)}
                        </span>
                        <span>{tEnums(`DistributionKind.${d.kind}`)}</span>
                        {d.byteSize ? (
                          <span>
                            {t("distribution.size")}: {formatBytes(Number(d.byteSize), locale)}
                          </span>
                        ) : null}
                        <span>
                          {t("distribution.status")}: {tEnums(`AvailabilityStatus.${d.availabilityStatus}`)}
                          {d.lastCheckedAt ? ` (${t("distribution.lastChecked", { date: date(d.lastCheckedAt) })})` : ""}
                        </span>
                      </p>
                    </div>
                    <a
                      href={`/api/out/distribution/${d.id}`}
                      rel="nofollow noopener"
                      className={buttonVariants({
                        variant: "outline",
                        size: "lg",
                      })}
                    >
                      {d.downloadUrl ? <Download aria-hidden="true" /> : <ExternalLink aria-hidden="true" />}
                      {d.downloadUrl ? t("distribution.download") : t("distribution.open")}
                      <span className="sr-only">
                        {d.title} {tCommon("externalLinkHint")}
                      </span>
                    </a>
                  </li>
                ))}
              </ul>
            ) : dataset.links.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t("distribution.none")}</p>
            ) : null}
            {dataset.links.length > 0 ? (
              <div className={dataset.distributions.length > 0 ? "mt-6" : undefined}>
                <h3 className="text-sm font-semibold">{t("alsoPublishedOn")}</h3>
                <ul className="mt-2 divide-y rounded-md border">
                  {dataset.links.map((l) => {
                    const place =
                      l.label ?? (l.hostingProvider === "HTTP" ? hostOf(l.url) : tEnums(`HostingProvider.${l.hostingProvider}`));
                    return (
                      <li key={l.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
                        <div className="min-w-0">
                          <p className="font-medium">{place}</p>
                          {place === hostOf(l.url) ? null : <p className="meta mt-1 truncate">{hostOf(l.url)}</p>}
                        </div>
                        <a
                          href={`/api/out/link/${l.id}`}
                          rel="nofollow noopener"
                          className={buttonVariants({ variant: "outline", size: "lg" })}
                        >
                          <ExternalLink aria-hidden="true" />
                          {t("distribution.open")}
                          <span className="sr-only">
                            {place} {tCommon("externalLinkHint")}
                          </span>
                        </a>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ) : null}
          </DetailSection>

          {/* Metadata (§6.3) */}
          <DetailSection id="metadata" title={t("sections.metadata")}>
            <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2">
              <Meta label={t("metadata.identifier")}>
                <span className="font-mono text-xs break-all">{dataset.id}</span>
              </Meta>
              <Meta label={t("metadata.creator")}>{dataset.creatorName ?? dataset.contributor.displayName}</Meta>
              <Meta label={t("metadata.publisher")}>{dataset.publisherName ?? tCommon("notSpecified")}</Meta>
              <Meta label={t("metadata.issued")}>{dataset.issuedDate ? date(dataset.issuedDate) : tCommon("notSpecified")}</Meta>
              <Meta label={t("metadata.modified")}>{date(dataset.updatedAt)}</Meta>
              <Meta label={t("metadata.slodPublished")}>{date(dataset.publishedAt)}</Meta>
              <Meta label={t("metadata.temporal")}>
                {formatTemporal(dataset.temporalStart, dataset.temporalEnd, locale) ??
                  dataset.temporalCoverageNote ??
                  tCommon("notSpecified")}
              </Meta>
              <Meta label={t("metadata.geographic")}>
                {dataset.geographicCoverage ?? tCommon("notSpecified")}
                {dataset.spatialGranularity ? ` · ${t("metadata.granularity")}: ${dataset.spatialGranularity}` : ""}
              </Meta>
              <Meta label={t("metadata.license")} wide>
                {dataset.licenseId ? (
                  dataset.licenseUrl ? (
                    <a href={dataset.licenseUrl} rel="noopener noreferrer" target="_blank" className="font-medium text-primary underline">
                      {dataset.licenseName ?? dataset.licenseId}
                    </a>
                  ) : (
                    (dataset.licenseName ?? dataset.licenseId)
                  )
                ) : (
                  <span className="text-warning">{t("licenseUnknown")}</span>
                )}
                {dataset.redistributionNotes ? (
                  <span className="mt-1 block text-muted-foreground">
                    {t("metadata.redistribution")}: {dataset.redistributionNotes}
                  </span>
                ) : null}
                {dataset.attributionText ? (
                  <span className="mt-1 block text-muted-foreground">
                    {t("metadata.attribution")}: {dataset.attributionText}
                  </span>
                ) : null}
              </Meta>
              <Meta label={t("metadata.language")}>{languageName(dataset.language, locale)}</Meta>
              {dataset.repositoryExternalId ? (
                <Meta label={t("metadata.repositoryId")}>
                  <span className="font-mono text-xs break-all">{dataset.repositoryExternalId}</span>
                </Meta>
              ) : null}
              <Meta label={t("metadata.keywords")} wide>
                {dataset.keywords.length ? dataset.keywords.join(", ") : tCommon("notSpecified")}
              </Meta>
            </dl>
          </DetailSection>

          {/* Data preview */}
          <DetailSection id="preview" title={t("sections.preview")}>
            {preview ? (
              <ScrollRegion label={t("sections.preview")} className="rounded-md border">
                <table className="w-full text-sm">
                  <caption className="caption-bottom p-3 text-left text-xs text-muted-foreground">
                    {t("previewCaption", { rows: preview.rows.length })}
                  </caption>
                  <thead className="bg-muted/60">
                    <tr>
                      {preview.columns.map((c) => (
                        <th key={c} scope="col" className="px-3 py-2 text-left font-mono text-xs font-semibold">
                          {c}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {preview.rows.map((row, i) => (
                      <tr key={i} className="border-t">
                        {row.map((cell, j) => (
                          <td key={j} className="px-3 py-2 whitespace-nowrap tabular-nums">
                            {cell === null ? <span className="text-muted-foreground">—</span> : String(cell)}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </ScrollRegion>
            ) : (
              <p className="text-sm text-muted-foreground">{t("previewNone")}</p>
            )}
          </DetailSection>

          {/* Sources (§9.3) */}
          <DetailSection id="sources" title={t("sections.sources")} description={t("sourcesIntro")}>
            {publicSources.length > 0 ? (
              <ul className="space-y-3">
                {publicSources.map((s) => (
                  <li key={s.id} className="rounded-md border p-4">
                    <p className="text-xs font-medium text-muted-foreground">{tEnums(`DatasetSourceRole.${s.role}`)}</p>
                    <p className="mt-1 font-medium">
                      <Link href={`/sources/${s.source.slug}`} className="hover:underline">
                        {s.source.name}
                        {s.source.acronym ? ` (${s.source.acronym})` : ""}
                      </Link>
                    </p>
                    {s.publication ? (
                      <p className="mt-1 text-sm">
                        {s.publication.title}
                        {s.publication.publicationYear ? ` (${s.publication.publicationYear})` : ""}
                        {" · "}
                        <a href={s.publication.url} rel="noopener noreferrer nofollow" target="_blank" className="text-primary underline">
                          {t("openPublication")}
                          <span className="sr-only"> {tCommon("externalLinkHint")}</span>
                        </a>
                      </p>
                    ) : null}
                    {s.pageReference || s.tableReference ? (
                      <p className="mt-1 text-sm text-muted-foreground">
                        {[
                          s.pageReference && t("pageReference", { ref: s.pageReference }),
                          s.tableReference && t("tableReference", { ref: s.tableReference }),
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </p>
                    ) : null}
                    {s.notes ? <p className="mt-1 text-sm text-muted-foreground">{s.notes}</p> : null}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">{t("sourcesNone")}</p>
            )}
          </DetailSection>

          {/* Methodology */}
          <DetailSection id="methodology" title={t("sections.methodology")}>
            {hasMethodology ? (
              <dl className="space-y-5">
                {methodology
                  .filter(([, v]) => v)
                  .map(([key, value]) => (
                    <div key={key}>
                      <dt className="font-semibold">{t(`methodology.${key}`)}</dt>
                      <dd className="mt-1 text-muted-foreground">
                        <Markdown>{value as string}</Markdown>
                      </dd>
                    </div>
                  ))}
              </dl>
            ) : (
              <p className="text-sm text-muted-foreground">{t("methodology.none")}</p>
            )}
          </DetailSection>

          {/* Data dictionary */}
          <DetailSection id="dictionary" title={t("sections.dictionary")}>
            {dictionary.length > 0 ? (
              <ScrollRegion label={t("sections.dictionary")} className="rounded-md border">
                <table className="w-full text-sm">
                  <caption className="sr-only">{t("dictionary.caption")}</caption>
                  <thead className="bg-muted/60 text-left">
                    <tr>
                      <th scope="col" className="px-3 py-2">
                        {t("dictionary.column")}
                      </th>
                      <th scope="col" className="px-3 py-2">
                        {t("dictionary.type")}
                      </th>
                      <th scope="col" className="px-3 py-2">
                        {t("dictionary.description")}
                      </th>
                      <th scope="col" className="px-3 py-2">
                        {t("dictionary.units")}
                      </th>
                      <th scope="col" className="px-3 py-2">
                        {t("dictionary.allowedValues")}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {dictionary.map((f) => (
                      <tr key={f.name} className="border-t align-top">
                        <th scope="row" className="px-3 py-2 text-left font-mono text-xs font-semibold">
                          {f.name}
                        </th>
                        <td className="px-3 py-2 font-mono text-xs">{f.type}</td>
                        <td className="px-3 py-2">{f.description ?? "—"}</td>
                        <td className="px-3 py-2">{f.units ?? "—"}</td>
                        <td className="px-3 py-2">{f.allowedValues ?? "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </ScrollRegion>
            ) : (
              <p className="text-sm text-muted-foreground">{t("dictionary.none")}</p>
            )}
          </DetailSection>

          {/* Quality report (§8) */}
          <DetailSection id="quality" title={t("sections.quality")}>
            <div className="space-y-4">
              <div className="rounded-md border p-4">
                <p className="text-sm font-medium">{t("quality.level")}</p>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <VerificationBadge level={dataset.verificationLevel} />
                  <span className="text-sm text-muted-foreground">
                    {tEnums(`VerificationLevelDescription.${dataset.verificationLevel}`)}
                  </span>
                </div>
                {latestVerification ? (
                  <p className="mt-2 text-xs text-muted-foreground">
                    {t("quality.verifiedOn", {
                      date: date(latestVerification.createdAt),
                    })}
                  </p>
                ) : null}
                <p className="mt-3 text-xs text-muted-foreground">{t("quality.noGovernmentEndorsement")}</p>
              </div>
              {dataset.repositoryCheck ? (
                <div className="rounded-md border p-4 text-sm">
                  <p className="font-medium">{t("quality.repository")}</p>
                  <p className="mt-1 text-muted-foreground">
                    {t(
                      dataset.repositoryCheck.status === "AVAILABLE"
                        ? "quality.repositoryAvailable"
                        : dataset.repositoryCheck.status === "UNAVAILABLE"
                          ? "quality.repositoryUnavailable"
                          : "quality.repositoryUndetermined",
                      { date: date(dataset.repositoryCheck.checkedAt) },
                    )}
                    {dataset.repositoryCheck.status !== "AVAILABLE" && dataset.lastAvailableAt
                      ? ` ${t("quality.lastAvailable", { date: date(dataset.lastAvailableAt) })}`
                      : null}
                  </p>
                </div>
              ) : null}
              {latestRun ? (
                <div className="space-y-3">
                  <p className="text-sm">
                    {t("quality.lastRun", {
                      date: latestRun.finishedAt ? date(latestRun.finishedAt) : "—",
                      version: latestRun.datasetVersion ?? dataset.version,
                    })}
                    <br />
                    <span className="text-muted-foreground">
                      <RunSummary locale={locale} summary={latestRun.summary} />
                    </span>
                  </p>
                  <CheckResults locale={locale} results={latestRun.results} label={t("sections.quality")} />
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">{t("quality.noRuns")}</p>
              )}
              {dataset.findings.length > 0 ? (
                <div className="space-y-2">
                  <h3 className="text-sm font-semibold">{t("quality.findings")}</h3>
                  <p className="text-xs text-muted-foreground">{t("quality.findingsNote")}</p>
                  <ul className="divide-y rounded-md border">
                    {dataset.findings.map((f) =>
                      f.results[0] ? (
                        <li key={f.id} className="space-y-1 px-4 py-3 text-sm">
                          <p className="flex flex-wrap items-center gap-2">
                            <Badge variant={f.results[0].outcome === "PASS" ? "default" : "warning"}>
                              {tEnums(`ValidationOutcome.${f.results[0].outcome}`)}
                            </Badge>
                            <span className="text-xs text-muted-foreground">{date(f.createdAt)}</span>
                          </p>
                          <p className="break-words whitespace-pre-line">{f.results[0].message}</p>
                        </li>
                      ) : null,
                    )}
                  </ul>
                </div>
              ) : null}
            </div>
          </DetailSection>

          {/* Versions */}
          <DetailSection id="versions" title={t("sections.versions")}>
            {dataset.versions.length > 0 ? (
              <ScrollRegion label={t("sections.versions")} className="rounded-md border">
                <table className="w-full text-sm">
                  <caption className="sr-only">{t("versions.caption")}</caption>
                  <thead className="bg-muted/60 text-left">
                    <tr>
                      <th scope="col" className="px-3 py-2">
                        {t("versions.version")}
                      </th>
                      <th scope="col" className="px-3 py-2">
                        {t("versions.date")}
                      </th>
                      <th scope="col" className="px-3 py-2">
                        {t("versions.notes")}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {dataset.versions.map((v) => (
                      <tr key={v.id} className="border-t align-top">
                        <th scope="row" className="px-3 py-2 text-left font-mono text-xs">
                          {v.version}
                        </th>
                        <td className="px-3 py-2 whitespace-nowrap">{date(v.publishedAt)}</td>
                        <td className="px-3 py-2 text-muted-foreground">{v.releaseNotes ?? "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </ScrollRegion>
            ) : (
              <p className="text-sm text-muted-foreground">{t("versions.none")}</p>
            )}
          </DetailSection>

          {/* Citation */}
          <DetailSection id="citation" title={t("sections.citation")}>
            <div className="space-y-4">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold">{t("citation.plain")}</h3>
                  <CopyButton text={plain} label={tCommon("copy")} variant="ghost" />
                </div>
                <p className="mt-2 rounded-md border bg-card p-3 font-mono text-xs leading-relaxed">{plain}</p>
              </div>
              <div>
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold">{t("citation.bibtex")}</h3>
                  <CopyButton text={bibtex} label={tCommon("copy")} variant="ghost" />
                </div>
                <ScrollRegion label={t("citation.bibtex")} className="mt-2 rounded-md border bg-card">
                  <pre className="p-3 font-mono text-xs">{bibtex}</pre>
                </ScrollRegion>
              </div>
            </div>
          </DetailSection>

          {related.length > 0 ? (
            <DetailSection id="related" title={t("sections.related")}>
              <DatasetList datasets={related} />
              <p className="mt-3 text-sm">
                <Link href={`/categories/${dataset.category.slug}`} className="font-medium text-primary hover:underline">
                  {t("related.viewCategory", { category: dataset.category.name })}
                </Link>
              </p>
            </DetailSection>
          ) : null}
        </div>

        {/* Sidebar: record status, actions (§6.2) + on-page navigation */}
        <aside className="space-y-6 lg:self-start">
          <RecordStatus level={dataset.verificationLevel} setOn={latestVerification ? date(latestVerification.createdAt) : null} />
          <section aria-labelledby="actions-heading" className="rounded-md border bg-card p-4">
            <h2 id="actions-heading" className="text-sm font-semibold">
              {t("actions.heading")}
            </h2>
            <div className="mt-3 flex flex-col gap-2">
              {dataset.repositoryUrl && dataset.hostingProvider ? (
                <a href={`/api/out/repository/${dataset.id}`} rel="nofollow noopener" className={buttonVariants({ size: "lg" })}>
                  <ExternalLink aria-hidden="true" />
                  {t("actions.openRepository", {
                    provider: tEnums(`HostingProvider.${dataset.hostingProvider}`),
                  })}
                  <span className="sr-only">{tCommon("externalLinkHint")}</span>
                </a>
              ) : null}
              {dataset.distributions.length > 0 ? (
                <a href="#distributions" className={buttonVariants({ variant: "outline", size: "lg" })}>
                  <Download aria-hidden="true" />
                  {t("actions.download")}
                </a>
              ) : null}
              <CopyButton text={plain} label={t("actions.copyCitation")} />
              <CopyButton text={canonicalUrl} label={t("actions.copyUrl")} />
              <details className="group rounded-md">
                <summary
                  className={`${buttonVariants({ variant: "ghost", size: "lg" })} w-full cursor-pointer list-none [&::-webkit-details-marker]:hidden`}
                >
                  <Flag aria-hidden="true" />
                  {t("actions.reportProblem")}
                </summary>
                <ReportProblem datasetId={dataset.id} />
              </details>
            </div>
          </section>
          <nav aria-labelledby="toc-heading" className="hidden border-l-2 pl-4 lg:sticky lg:top-6 lg:block">
            <h2 id="toc-heading" className="text-sm font-semibold">
              {t("sectionsNav")}
            </h2>
            <ul className="mt-2 space-y-1 text-sm">
              {SECTION_IDS.map((id) => (
                <li key={id}>
                  <a href={`#${id}`} className="block py-1 text-muted-foreground hover:text-foreground hover:underline">
                    {t(`sections.${id}`)}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
        </aside>
      </div>
    </>
  );
}

function DetailSection({
  id,
  title,
  description,
  children,
}: {
  id: string;
  title: string;
  description?: string;
  children: React.ReactNode;
}) {
  return (
    <section id={id} aria-labelledby={`${id}-heading`} className="scroll-mt-24">
      <h2 id={`${id}-heading`} className="heading-serif border-b pb-2 text-2xl">
        {title}
      </h2>
      {description ? <p className="mt-1 text-sm text-muted-foreground">{description}</p> : null}
      <div className="mt-4">{children}</div>
    </section>
  );
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="px-4 py-3 sm:border-r sm:border-b">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 text-sm font-medium">{children}</dd>
    </div>
  );
}

const LEVELS: VerificationLevel[] = ["COMMUNITY_SUBMITTED", "METADATA_REVIEWED", "DATA_VALIDATED"];

/**
 * The three review levels as a ladder, with this record's level marked.
 * Spells out that metadata review is not data validation (design.md).
 */
async function RecordStatus({ level, setOn }: { level: VerificationLevel; setOn: string | null }) {
  const t = await getTranslations("Dataset.status");
  const tEnums = await getTranslations("Enums");
  const current = LEVELS.indexOf(level);
  return (
    <section aria-labelledby="status-heading" className="rounded-md border bg-card p-4">
      <h2 id="status-heading" className="text-sm font-semibold">
        {t("heading")}
      </h2>
      <ol className="mt-3 space-y-3">
        {LEVELS.map((l, i) => {
          const reached = i <= current;
          const isCurrent = i === current;
          return (
            <li key={l} aria-current={isCurrent ? "step" : undefined} className="flex gap-2.5">
              <span
                className={
                  reached
                    ? "mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-sm bg-primary text-primary-foreground"
                    : "mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-sm border border-input text-muted-foreground"
                }
                aria-hidden="true"
              >
                {reached ? <Check className="size-3.5" /> : <Circle className="size-2" />}
              </span>
              <span className="min-w-0 text-sm">
                <span className={isCurrent ? "font-semibold" : reached ? "font-medium" : "text-muted-foreground"}>
                  {tEnums(`VerificationLevel.${l}`)}
                </span>
                <span className="sr-only"> — {isCurrent ? t("current") : reached ? t("reached") : t("notReached")}</span>
                {isCurrent ? (
                  <span className="mt-0.5 block text-xs text-muted-foreground">{tEnums(`VerificationLevelDescription.${l}`)}</span>
                ) : null}
              </span>
            </li>
          );
        })}
      </ol>
      {setOn ? <p className="meta mt-3">{t("reviewedOn", { date: setOn })}</p> : null}
      {level !== "DATA_VALIDATED" ? <p className="mt-3 border-t pt-3 text-xs text-muted-foreground">{t("metadataNotData")}</p> : null}
      <p className="mt-2 text-xs">
        <Link href="/policies/review" className="text-primary hover:underline">
          {t("learnMore")}
        </Link>
      </p>
    </section>
  );
}

function Meta({ label, children, wide = false }: { label: string; children: React.ReactNode; wide?: boolean }) {
  return (
    <div className={wide ? "sm:col-span-2" : undefined}>
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 text-sm">{children}</dd>
    </div>
  );
}

function languageName(code: string, locale: string) {
  try {
    return new Intl.DisplayNames([locale], { type: "language" }).of(code) ?? code;
  } catch {
    return code;
  }
}

/** schema.org Dataset JSON-LD (Google Dataset Search). DCAT export is Phase 2. */
function datasetJsonLd(d: DatasetDetail, url: string) {
  const temporal =
    d.temporalStart || d.temporalEnd
      ? `${d.temporalStart?.toISOString().slice(0, 10) ?? ".."}/${d.temporalEnd?.toISOString().slice(0, 10) ?? ".."}`
      : undefined;
  return {
    "@context": "https://schema.org",
    "@type": "Dataset",
    "@id": url,
    url,
    name: d.title,
    description: d.summary.length >= 50 ? d.summary : `${d.summary} ${d.description}`.slice(0, 5000),
    identifier: d.id,
    version: d.version,
    keywords: d.keywords,
    inLanguage: d.language,
    license: d.licenseUrl ?? undefined,
    // Creator type (person vs organisation) and access cost are not recorded,
    // so they are omitted rather than guessed. Authors appear in the citation.
    datePublished: d.publishedAt.toISOString(),
    dateModified: d.updatedAt.toISOString(),
    temporalCoverage: temporal,
    spatialCoverage: d.geographicCoverage
      ? { "@type": "Place", name: `${d.geographicCoverage}, Sri Lanka` }
      : { "@type": "Place", name: "Sri Lanka" },
    // d.sources is already limited to public sources and public publications.
    isBasedOn: d.sources.flatMap((s) => (s.publication ? [s.publication.url] : [])),
    // The same dataset published elsewhere.
    sameAs: d.links.length ? d.links.map((l) => l.url) : undefined,
    distribution: d.distributions.map((dist) => ({
      "@type": "DataDownload",
      name: dist.title,
      encodingFormat: dist.mediaType ?? dist.format,
      contentUrl: dist.downloadUrl ?? dist.accessUrl,
    })),
    includedInDataCatalog: {
      "@type": "DataCatalog",
      name: "Sri Lanka Open Data Directory (SLOD)",
    },
  };
}

/** "www.kaggle.com" -> "kaggle.com"; anything unparseable is shown as stored. */
function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}
