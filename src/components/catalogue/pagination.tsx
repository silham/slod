import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export function Pagination({ page, pageCount, hrefFor }: { page: number; pageCount: number; hrefFor: (page: number) => string }) {
  const t = useTranslations("Common");
  if (pageCount <= 1) return null;
  const prev = page > 1 ? page - 1 : null;
  const next = page < pageCount ? page + 1 : null;
  const linkClass = buttonVariants({ variant: "outline", size: "lg" });

  return (
    <nav aria-label={t("pagination")} className="mt-8 flex items-center justify-between gap-4">
      {prev ? (
        <Link href={hrefFor(prev)} rel="prev" className={linkClass}>
          {t("previous")}
        </Link>
      ) : (
        <span className={cn(linkClass, "pointer-events-none opacity-40")} aria-disabled="true">
          {t("previous")}
        </span>
      )}
      <p className="text-sm text-muted-foreground" aria-current="page">
        {t("page", { page, total: pageCount })}
      </p>
      {next ? (
        <Link href={hrefFor(next)} rel="next" className={linkClass}>
          {t("next")}
        </Link>
      ) : (
        <span className={cn(linkClass, "pointer-events-none opacity-40")} aria-disabled="true">
          {t("next")}
        </span>
      )}
    </nav>
  );
}
