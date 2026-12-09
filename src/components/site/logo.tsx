/** SLOD mark: an abstract data grid inside a rounded square. Decorative. */
export function Logo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true" className={className}>
      <rect width="32" height="32" rx="8" className="fill-primary" />
      <g className="fill-primary-foreground">
        <rect x="7" y="7" width="8" height="8" rx="2" />
        <rect x="17" y="7" width="8" height="8" rx="2" opacity="0.6" />
        <rect x="7" y="17" width="8" height="8" rx="2" opacity="0.6" />
      </g>
      <rect x="17" y="17" width="8" height="8" rx="2" fill="var(--brand-bright)" />
    </svg>
  );
}
