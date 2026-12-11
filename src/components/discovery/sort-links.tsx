import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { cn } from "@/lib/utils";
import { toSearchParams, type DiscoveryQuery, type Sort } from "@/server/modules/discovery/params";

export function SortLinks({ query }: { query: DiscoveryQuery }) {
  const t = useTranslations("Datasets");
  const sorts: Sort[] = query.q ? ["relevance", "recent", "updated", "title"] : ["recent", "updated", "title"];
  return (
    <nav aria-label={t("sortLabel")} className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
      <span className="text-muted-foreground">{t("sortLabel")}:</span>
      {sorts.map((s) => {
        const active = query.sort === s;
        const qs = toSearchParams(query, { sort: s, page: undefined }).toString();
        return (
          <Link
            key={s}
            href={`/datasets${qs ? `?${qs}` : ""}`}
            aria-current={active ? "true" : undefined}
            className={cn(
              "border-b-2 py-0.5",
              active ? "border-primary font-medium text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            {t(`sort.${s}`)}
          </Link>
        );
      })}
    </nav>
  );
}
