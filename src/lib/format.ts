/** Locale-aware formatting helpers that are not covered by next-intl's formatter. */

export function formatBytes(bytes: number, locale: string): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "";
  const units = ["byte", "kilobyte", "megabyte", "gigabyte", "terabyte"] as const;
  let i = 0;
  let value = bytes;
  while (value >= 1000 && i < units.length - 1) {
    value /= 1000;
    i++;
  }
  return new Intl.NumberFormat(locale, {
    style: "unit",
    unit: units[i],
    unitDisplay: "short",
    maximumFractionDigits: value < 10 && i > 0 ? 1 : 0,
  }).format(value);
}

/** "January 2018 – June 2024", or a single period, or null when unknown. */
export function formatTemporal(start: Date | null, end: Date | null, locale: string): string | null {
  if (!start && !end) return null;
  const fmt = new Intl.DateTimeFormat(locale, { year: "numeric", month: "long", timeZone: "UTC" });
  if (start && end) {
    const a = fmt.format(start);
    const b = fmt.format(end);
    return a === b ? a : `${a} – ${b}`;
  }
  return start ? `${fmt.format(start)} –` : `– ${fmt.format(end!)}`;
}
