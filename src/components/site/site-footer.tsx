import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { Logo } from "./logo";
import { CurrentYear } from "./current-year";

export function SiteFooter() {
  const t = useTranslations("Footer");
  const tNav = useTranslations("Nav");
  const tCommon = useTranslations("Common");
  const tMeta = useTranslations("Meta");

  const columns = [
    {
      heading: t("explore"),
      links: [
        { href: "/datasets", label: tNav("datasets") },
        { href: "/categories", label: tNav("categories") },
        { href: "/sources", label: tNav("sources") },
        { href: "/contributors", label: t("contributors") },
      ],
    },
    {
      heading: t("contribute"),
      links: [
        { href: "/contribute", label: tNav("contribute") },
        { href: "/policies/submission-guidelines", label: t("submissionGuidelines") },
        { href: "/policies/contributor-guidelines", label: t("contributorGuidelines") },
        { href: "/policies/review", label: t("reviewPolicy") },
      ],
    },
    {
      heading: t("about"),
      links: [
        { href: "/about", label: tNav("about") },
        { href: "/methodology", label: t("methodology") },
        { href: "/developers", label: t("developers") },
      ],
    },
    {
      heading: t("policies"),
      links: [
        { href: "/policies/terms", label: t("terms") },
        { href: "/policies/privacy", label: t("privacy") },
        { href: "/policies/licensing", label: t("licensing") },
        { href: "/policies/takedown", label: t("takedown") },
        { href: "/policies/corrections", label: t("corrections") },
      ],
    },
  ];

  return (
    <footer className="mt-16 border-t bg-card">
      <div className="container-page py-12">
        <div className="grid gap-10 md:grid-cols-[1.4fr_repeat(4,1fr)]">
          <div className="space-y-3">
            <div className="flex items-center gap-2 font-semibold">
              <Logo className="size-7" />
              <span>{tMeta("siteFullName")}</span>
            </div>
            <p className="max-w-xs text-sm text-muted-foreground">{tCommon("independenceNotice")}</p>
          </div>
          {columns.map((col) => (
            <nav key={col.heading} aria-label={col.heading}>
              <h2 className="text-sm font-semibold">{col.heading}</h2>
              <ul className="mt-3 space-y-2">
                {col.links.map((link) => (
                  <li key={link.href}>
                    <Link href={link.href} className="text-sm text-muted-foreground hover:text-foreground hover:underline">
                      {link.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
          ))}
        </div>
        <p className="mt-10 border-t pt-6 text-xs text-muted-foreground">
          <CurrentYear render={(year) => t("copyright", { year })} />
        </p>
      </div>
    </footer>
  );
}
