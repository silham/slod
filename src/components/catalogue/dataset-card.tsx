import Image from "next/image";
import { useFormatter, useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { IMAGE_HEIGHT, IMAGE_WIDTH } from "@/lib/images";
import { cn } from "@/lib/utils";
import type { DatasetCard as DatasetCardData } from "@/server/modules/catalogue/queries";
import { VerificationBadge } from "./verification-badge";
import { FormatList } from "./format-list";

/**
 * One dataset in a result list (spec §5.4): preview image, title, summary,
 * publisher, category, formats, last update and review status. Links to the
 * permanent dataset page.
 */
export function DatasetRow({ dataset, headingLevel = 3 }: { dataset: DatasetCardData; headingLevel?: 2 | 3 }) {
  const t = useTranslations("Datasets.card");
  const format = useFormatter();
  const Heading = headingLevel === 2 ? "h2" : "h3";

  return (
    <article className="grid grid-cols-[5rem_1fr] items-start gap-x-4 gap-y-2 py-5 sm:grid-cols-[10rem_1fr] md:grid-cols-[10rem_1fr_auto] md:gap-x-5">
      {/* Decorative: the title beside it names the dataset. */}
      <Image
        src={dataset.image}
        alt=""
        width={IMAGE_WIDTH}
        height={IMAGE_HEIGHT}
        unoptimized
        className="aspect-video w-full rounded-sm border bg-muted object-cover"
      />
      <div className="min-w-0">
        <Heading className="heading-serif text-lg leading-snug">
          <Link href={`/datasets/${dataset.slug}`} className="text-foreground underline-offset-4 hover:text-primary hover:underline">
            {dataset.title}
          </Link>
        </Heading>
        <p className="mt-1 line-clamp-2 max-w-3xl text-sm text-muted-foreground">{dataset.summary}</p>
        <dl className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-muted-foreground">
          <div className="flex gap-1">
            <dt className="sr-only">{t("publisher")}</dt>
            <dd className="font-medium text-foreground">
              {dataset.source ? (
                (dataset.source.acronym ?? dataset.source.name)
              ) : (
                <span className="font-normal text-muted-foreground">{t("contributor", { name: dataset.contributor.displayName })}</span>
              )}
            </dd>
          </div>
          <div className="flex gap-1">
            <dt className="sr-only">{t("category")}</dt>
            <dd>
              <Link href={{ pathname: "/datasets", query: { category: dataset.category.slug } }} className="text-primary hover:underline">
                {dataset.category.name}
              </Link>
            </dd>
          </div>
          {dataset.formats.length > 0 ? (
            <div className="flex gap-1">
              <dt className="sr-only">{t("formats")}</dt>
              <dd>
                <FormatList formats={dataset.formats} label={t("formats")} />
              </dd>
            </div>
          ) : null}
          <div className="flex gap-1">
            <dt className="sr-only">{t("updatedLabel")}</dt>
            <dd className="font-mono tabular-nums">
              <time dateTime={dataset.updatedAt.toISOString()}>
                {t("updated", { date: format.dateTime(dataset.updatedAt, { dateStyle: "medium" }) })}
              </time>
            </dd>
          </div>
        </dl>
      </div>
      <div className="col-start-2 md:col-start-auto md:pt-1 md:text-right">
        <VerificationBadge level={dataset.verificationLevel} />
      </div>
    </article>
  );
}

export function DatasetList({
  datasets,
  headingLevel,
  className,
}: {
  datasets: DatasetCardData[];
  headingLevel?: 2 | 3;
  className?: string;
}) {
  return (
    <ul className={cn("divide-y border-y", className)}>
      {datasets.map((d) => (
        <li key={d.id}>
          <DatasetRow dataset={d} headingLevel={headingLevel} />
        </li>
      ))}
    </ul>
  );
}
