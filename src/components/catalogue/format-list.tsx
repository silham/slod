export function FormatList({ formats, label }: { formats: string[]; label: string }) {
  if (formats.length === 0) return null;
  return (
    <ul aria-label={label} className="flex flex-wrap gap-1">
      {formats.map((f) => (
        <li key={f} className="rounded border bg-muted/60 px-1.5 py-0.5 font-mono text-[11px] leading-none text-muted-foreground">
          {f}
        </li>
      ))}
    </ul>
  );
}
