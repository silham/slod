"use client";

import { useTranslations } from "next-intl";
import { Link, usePathname } from "@/i18n/navigation";
import { cn } from "@/lib/utils";

const ITEMS = [
  { href: "/dashboard", key: "overview", exact: true },
  { href: "/dashboard/submissions", key: "submissions", exact: false },
  { href: "/dashboard/datasets", key: "datasets", exact: false },
  { href: "/dashboard/profile", key: "profile", exact: false },
  { href: "/dashboard/tokens", key: "tokens", exact: false },
] as const;

export function DashboardNav() {
  const t = useTranslations("Dashboard.nav");
  const pathname = usePathname();
  return (
    <nav aria-label={t("overview")} className="-mx-1 flex gap-1 overflow-x-auto border-b pb-px">
      {ITEMS.map((item) => {
        const active = item.exact ? pathname === item.href : pathname.startsWith(item.href);
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "-mb-px border-b-2 px-3 py-2 text-sm font-medium whitespace-nowrap",
              active ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            {t(item.key)}
          </Link>
        );
      })}
    </nav>
  );
}
