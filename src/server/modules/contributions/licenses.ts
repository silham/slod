/**
 * Licences a contributor can choose. There is no default: the contributor must
 * pick one, describe a custom licence, or state that the licence is unknown
 * (with an explanation the reviewer checks).
 */
export const KNOWN_LICENSES = [
  { id: "CC-BY-4.0", name: "Creative Commons Attribution 4.0", url: "https://creativecommons.org/licenses/by/4.0/" },
  { id: "CC-BY-SA-4.0", name: "Creative Commons Attribution-ShareAlike 4.0", url: "https://creativecommons.org/licenses/by-sa/4.0/" },
  { id: "CC-BY-NC-4.0", name: "Creative Commons Attribution-NonCommercial 4.0", url: "https://creativecommons.org/licenses/by-nc/4.0/" },
  {
    id: "CC0-1.0",
    name: "Creative Commons Zero 1.0 (public domain dedication)",
    url: "https://creativecommons.org/publicdomain/zero/1.0/",
  },
  { id: "ODbL-1.0", name: "Open Data Commons Open Database License 1.0", url: "https://opendatacommons.org/licenses/odbl/1-0/" },
  { id: "ODC-By-1.0", name: "Open Data Commons Attribution License 1.0", url: "https://opendatacommons.org/licenses/by/1-0/" },
  {
    id: "PDDL-1.0",
    name: "Open Data Commons Public Domain Dedication and License 1.0",
    url: "https://opendatacommons.org/licenses/pddl/1-0/",
  },
  { id: "MIT", name: "MIT License", url: "https://opensource.org/license/mit" },
  { id: "Apache-2.0", name: "Apache License 2.0", url: "https://www.apache.org/licenses/LICENSE-2.0" },
] as const;

export const LICENSE_CHOICES = [...KNOWN_LICENSES.map((l) => l.id), "custom", "unknown"] as const;
export type LicenseChoice = (typeof LICENSE_CHOICES)[number];

export function knownLicense(id: string) {
  return KNOWN_LICENSES.find((l) => l.id === id) ?? null;
}

/**
 * Match a provider's licence hint (e.g. "cc-by-4.0", "CC-BY-4.0") to a known
 * licence, for display as a suggestion only. Never applied automatically.
 */
export function matchLicenseHint(hint: unknown): (typeof KNOWN_LICENSES)[number] | null {
  if (typeof hint !== "string") return null;
  const h = hint.trim().toLowerCase();
  return KNOWN_LICENSES.find((l) => l.id.toLowerCase() === h) ?? null;
}
