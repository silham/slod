import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { NavLinks } from "./nav-links";
import { AuthControls } from "./auth-controls";
import { ThemeToggle } from "./theme-toggle";
import { MobileMenu } from "./mobile-menu";
import { Logo } from "./logo";

export const NAV_ITEMS = [
  { href: "/", key: "home" },
  { href: "/datasets", key: "datasets" },
  { href: "/categories", key: "categories" },
  { href: "/sources", key: "sources" },
  { href: "/contribute", key: "contribute" },
  { href: "/about", key: "about" },
] as const;

export function SiteHeader() {
  const t = useTranslations("Nav");
  const tMeta = useTranslations("Meta");
  const items = NAV_ITEMS.map((item) => ({ href: item.href, label: t(item.key) }));

  return (
    <header className="sticky top-0 z-40 border-b bg-background/90 backdrop-blur supports-[backdrop-filter]:bg-background/75">
      <div className="container-page flex h-16 items-center gap-6">
        <Link href="/" className="flex items-center gap-2 rounded-md font-semibold tracking-tight">
          <Logo className="size-7" />
          <span className="text-lg">{tMeta("siteName")}</span>
          <span className="sr-only">— {tMeta("siteFullName")}</span>
        </Link>
        <nav aria-label={t("label")} className="hidden flex-1 lg:block">
          <NavLinks items={items} />
        </nav>
        <div className="ml-auto flex items-center gap-2">
          <ThemeToggle />
          <div className="hidden sm:flex">
            <AuthControls />
          </div>
          <MobileMenu items={items} />
        </div>
      </div>
    </header>
  );
}
