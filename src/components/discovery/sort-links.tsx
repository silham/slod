import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { cn } from "@/lib/utils";
import { toSearchParams, type DiscoveryQuery, type Sort } from "@/server/modules/discovery/params";

export function SortLinks({ query }: { query: DiscoveryQuery }) {
  const t = useTranslations("Datasets");
  const sorts: Sort[] = query.q ? ["relevance", "recent", "updated", "title"] : ["recent", "updated", "title"];
  return (
    <nav aria-label={t("sortLabel")} className="flex flex-wrap items-center gap-1 text-sm">
      <span className="mr-1 text-muted-foreground">{t("sortLabel")}:</span>
      {sorts.map((s) => {
        const active = query.sort === s;
        const qs = toSearchParams(query, { sort: s, page: undefined }).toString();
        return (
          <Link
            key={s}
            href={`/datasets${qs ? `?${qs}` : ""}`}
            aria-current={active ? "true" : undefined}
            className={cn(
              "rounded-md px-2 py-1",
              active ? "bg-accent font-medium text-accent-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground",
            )}
          >
            {t(`sort.${s}`)}
          </Link>
        );
      })}
    </nav>
  );
}
