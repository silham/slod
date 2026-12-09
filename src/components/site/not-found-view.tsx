import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { buttonVariants } from "@/components/ui/button";

export function NotFoundView() {
  const t = useTranslations("NotFound");
  return (
    <div className="container-page flex flex-col items-center py-24 text-center">
      <p className="font-mono text-sm text-muted-foreground">404</p>
      <h1 className="mt-2 text-3xl font-semibold tracking-tight">{t("title")}</h1>
      <p className="mt-3 max-w-md text-muted-foreground">{t("description")}</p>
      <div className="mt-8 flex flex-wrap justify-center gap-3">
        <Link href="/" className={buttonVariants({ size: "lg" })}>
          {t("backHome")}
        </Link>
        <Link href="/datasets" className={buttonVariants({ variant: "outline", size: "lg" })}>
          {t("searchDatasets")}
        </Link>
      </div>
    </div>
  );
}
