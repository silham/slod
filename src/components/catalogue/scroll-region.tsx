import { cn } from "@/lib/utils";

/**
 * A horizontally scrollable container that keyboard users can focus and
 * scroll (WCAG 2.1.1; axe `scrollable-region-focusable`).
 */
export function ScrollRegion({ label, className, children }: { label: string; className?: string; children: React.ReactNode }) {
  return (
    <div
      role="region"
      aria-label={label}
      tabIndex={0}
      className={cn("overflow-x-auto focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring", className)}
    >
      {children}
    </div>
  );
}
