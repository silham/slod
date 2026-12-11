import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { NavLinks } from "./nav-links";
import { AuthControls } from "./auth-controls";
import { ThemeToggle } from "./theme-toggle";
import { MobileMenu } from "./mobile-menu";
import { Logo } from "./logo";

export const NAV_ITEMS = [
  { href: "/datasets", key: "datasets" },
  { href: "/categories", key: "categories" },
  { href: "/sources", key: "sources" },
  { href: "/about", key: "about" },
  { href: "/contribute", key: "contribute" },
] as const;

export function SiteHeader() {
  const t = useTranslations("Nav");
  const tMeta = useTranslations("Meta");
  const items = NAV_ITEMS.map((item) => ({ href: item.href, label: t(item.key) }));

  return (
    <header className="border-b bg-card">
      <div className="container-page flex h-16 items-center gap-8">
        <Link href="/" className="flex shrink-0 items-center gap-3 rounded-sm">
          <Logo className="size-8" />
          <span className="flex flex-col leading-tight">
            <span className="heading-serif text-xl">{tMeta("siteName")}</span>
            <span className="hidden text-xs text-muted-foreground md:block">{tMeta("siteFullName")}</span>
          </span>
        </Link>
        <nav aria-label={t("label")} className="hidden h-full flex-1 lg:block">
          <NavLinks items={items} />
        </nav>
        <div className="ml-auto flex items-center gap-1">
          <div className="hidden sm:flex">
            <AuthControls />
          </div>
          <ThemeToggle />
          <MobileMenu items={items} />
        </div>
      </div>
    </header>
  );
}
