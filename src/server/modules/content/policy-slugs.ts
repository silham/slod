/** Policy page slugs (kept dependency-free so Proxy can import it). */
export const POLICY_SLUGS = [
  "terms",
  "privacy",
  "submission-guidelines",
  "contributor-guidelines",
  "licensing",
  "takedown",
  "review",
  "corrections",
] as const;
export type PolicySlug = (typeof POLICY_SLUGS)[number];

export function isPolicySlug(value: string): value is PolicySlug {
  return (POLICY_SLUGS as readonly string[]).includes(value);
}
