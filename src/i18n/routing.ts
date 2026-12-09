import { defineRouting } from "next-intl/routing";

/**
 * English is the only first-release locale. Sinhala ("si") and Tamil ("ta")
 * are added here later; `as-needed` keeps English URLs unprefixed (/datasets)
 * so adding locales never changes existing canonical URLs.
 */
export const routing = defineRouting({
  locales: ["en"],
  defaultLocale: "en",
  localePrefix: "as-needed",
});

export type Locale = (typeof routing.locales)[number];

/** Narrow a route param to a supported locale (falls back to the default). */
export function asLocale(value: string | undefined): Locale {
  return (routing.locales as readonly string[]).includes(value ?? "") ? (value as Locale) : routing.defaultLocale;
}
