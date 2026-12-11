import { useTranslations } from "next-intl";
import { X } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { toSearchParams, type DiscoveryQuery } from "@/server/modules/discovery/params";
import type { FilterOptions } from "@/server/modules/discovery/search";

const KEYS = [
  "q",
  "category",
  "subcategory",
  "source",
  "contributor",
  "format",
  "license",
  "verification",
  "host",
  "geo",
  "year",
  "publishedFrom",
  "publishedTo",
  "updatedFrom",
  "updatedTo",
] as const;

type Key = (typeof KEYS)[number];

/**
 * The filters currently applied, each with a link that removes just that one.
 * Plain links, so it works without JavaScript.
 */
export function ActiveFilters({ query, options }: { query: DiscoveryQuery; options: FilterOptions }) {
  const t = useTranslations("Datasets");
  const tEnums = useTranslations("Enums");

  const display = (key: Key, value: string): string => {
    switch (key) {
      case "category":
        return options.categories.find((c) => c.slug === value)?.name ?? value;
      case "subcategory":
        return options.categories.flatMap((c) => c.children).find((c) => c.slug === value)?.name ?? value;
      case "source":
        return options.sources.find((s) => s.slug === value)?.name ?? value;
      case "contributor":
        return options.contributors.find((c) => c.username === value)?.displayName ?? value;
      case "license":
        return options.licenses.find((l) => l.id === value)?.name ?? value;
      case "verification":
        return tEnums(`VerificationLevel.${value as "DATA_VALIDATED"}`);
      case "host":
        return tEnums(`HostingProvider.${value as "GITHUB"}`);
      default:
        return value;
    }
  };

  const active = KEYS.flatMap((key) => {
    const value = query[key];
    if (value === undefined || value === null || value === "") return [];
    return [{ key, label: t(`filters.${key}`), value: display(key, String(value)) }];
  });
  if (active.length === 0) return null;

  return (
    <div className="mt-4 flex flex-wrap items-center gap-2 text-sm">
      <h2 className="text-muted-foreground">{t("activeFilters")}:</h2>
      <ul className="flex flex-wrap gap-2">
        {active.map((f) => {
          // Relevance ordering only exists with a search, so it goes with the search.
          const sort = f.key === "q" && query.sort === "relevance" ? undefined : query.sort;
          const qs = toSearchParams(query, { [f.key]: undefined, sort, page: undefined }).toString();
          return (
            <li key={f.key}>
              <Link
                href={`/datasets${qs ? `?${qs}` : ""}`}
                className="inline-flex items-center gap-1.5 rounded-sm border border-input bg-card px-2 py-0.5 hover:border-primary hover:text-primary"
                aria-label={t("removeFilter", { label: f.label, value: f.value })}
              >
                <span className="text-muted-foreground">{f.label}:</span>
                <span className="font-medium">{f.value}</span>
                <X className="size-3.5" aria-hidden="true" />
              </Link>
            </li>
          );
        })}
      </ul>
      <Link href="/datasets" className="text-primary hover:underline">
        {t("clearFilters")}
      </Link>
    </div>
  );
}
