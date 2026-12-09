import { useFormatter, useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import type { DatasetCard as DatasetCardData } from "@/server/modules/catalogue/queries";
import { VerificationBadge } from "./verification-badge";
import { FormatList } from "./format-list";

/** Dataset result card (spec §5.4). Links to the permanent dataset page. */
export function DatasetCard({ dataset, headingLevel = 3 }: { dataset: DatasetCardData; headingLevel?: 2 | 3 }) {
  const t = useTranslations("Datasets.card");
  const format = useFormatter();
  const Heading = headingLevel === 2 ? "h2" : "h3";

  return (
    <article className="group relative flex h-full flex-col rounded-xl border bg-card p-5 transition-shadow focus-within:ring-2 focus-within:ring-ring hover:shadow-md">
      <div className="mb-2 flex flex-wrap items-center gap-2 text-xs">
        <Link
          href={{ pathname: "/datasets", query: { category: dataset.category.slug } }}
          className="relative z-10 font-medium text-primary hover:underline"
        >
          {dataset.category.name}
        </Link>
        <VerificationBadge level={dataset.verificationLevel} />
      </div>
      <Heading className="text-base leading-snug font-semibold">
        <Link
          href={`/datasets/${dataset.slug}`}
          className="group-hover:underline after:absolute after:inset-0 after:content-[''] focus:outline-none"
        >
          {dataset.title}
        </Link>
      </Heading>
      <p className="mt-2 line-clamp-3 text-sm text-muted-foreground">{dataset.summary}</p>
      <ul className="mt-4 space-y-1 text-xs text-muted-foreground">
        <li>{t("contributor", { name: dataset.contributor.displayName })}</li>
        {dataset.source ? <li>{t("source", { name: dataset.source.acronym ?? dataset.source.name })}</li> : null}
        <li>
          <time dateTime={dataset.publishedAt.toISOString()}>
            {t("published", { date: format.dateTime(dataset.publishedAt, { dateStyle: "medium" }) })}
          </time>
        </li>
      </ul>
      <div className="mt-auto pt-4">
        <FormatList formats={dataset.formats} label={t("formats")} />
      </div>
    </article>
  );
}

export function DatasetGrid({ datasets, headingLevel }: { datasets: DatasetCardData[]; headingLevel?: 2 | 3 }) {
  return (
    <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {datasets.map((d) => (
        <li key={d.id}>
          <DatasetCard dataset={d} headingLevel={headingLevel} />
        </li>
      ))}
    </ul>
  );
}
