"use client";

import { useEffect, useRef } from "react";
import { useTranslations } from "next-intl";
import { Menu, X } from "lucide-react";
import { usePathname } from "@/i18n/navigation";
import { NavLinks } from "./nav-links";
import { AuthControls } from "./auth-controls";

/** Disclosure menu for small screens. Uses <details> so it works without JS. */
export function MobileMenu({ items }: { items: { href: string; label: string }[] }) {
  const t = useTranslations("Nav");
  const ref = useRef<HTMLDetailsElement>(null);
  const pathname = usePathname();

  // Close after navigation.
  useEffect(() => {
    if (ref.current) ref.current.open = false;
  }, [pathname]);

  return (
    <details ref={ref} className="group relative lg:hidden">
      <summary
        className="flex size-9 cursor-pointer list-none items-center justify-center rounded-md hover:bg-muted [&::-webkit-details-marker]:hidden"
        aria-label={t("openMenu")}
      >
        <Menu className="size-5 group-open:hidden" aria-hidden="true" />
        <X className="hidden size-5 group-open:block" aria-hidden="true" />
      </summary>
      <div className="absolute right-0 mt-2 w-64 rounded-lg border bg-popover p-2 shadow-lg">
        <nav aria-label={t("label")}>
          <NavLinks items={items} vertical />
        </nav>
        <div className="mt-2 border-t pt-2 sm:hidden">
          <AuthControls stacked />
        </div>
      </div>
    </details>
  );
}
