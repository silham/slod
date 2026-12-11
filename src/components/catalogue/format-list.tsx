export function FormatList({ formats, label }: { formats: string[]; label: string }) {
  if (formats.length === 0) return null;
  return (
    <ul aria-label={label} className="flex flex-wrap gap-1">
      {formats.map((f) => (
        <li key={f} className="rounded-sm border bg-card px-1.5 py-0.5 font-mono text-[11px] leading-none text-foreground/80">
          {f}
        </li>
      ))}
    </ul>
  );
}
