import { cn } from "@/lib/utils";

/** SLOD mark: a flat four-cell data grid. Decorative. `inverse` is for dark brand surfaces (footer). */
export function Logo({ className, inverse = false }: { className?: string; inverse?: boolean }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true" className={className}>
      <rect width="32" height="32" rx="4" className={cn(inverse ? "fill-brand-foreground" : "fill-brand dark:fill-primary")} />
      <g className={cn(inverse ? "fill-brand" : "fill-brand-foreground dark:fill-primary-foreground")}>
        <rect x="7" y="7" width="8" height="8" rx="1" />
        <rect x="17" y="7" width="8" height="8" rx="1" opacity="0.55" />
        <rect x="7" y="17" width="8" height="8" rx="1" opacity="0.55" />
      </g>
      <rect x="17" y="17" width="8" height="8" rx="1" fill="var(--gold)" />
    </svg>
  );
}
