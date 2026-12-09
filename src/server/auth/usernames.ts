const MAX = 30;

/** Derive a URL-safe username candidate from a display name or email. */
export function usernameCandidate(nameOrEmail: string): string {
  const base = nameOrEmail.split("@")[0] ?? "";
  const slug = base
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, MAX)
    .replace(/-+$/g, "");
  return slug.length >= 3 ? slug : `contributor${slug ? `-${slug}` : ""}`;
}

export const RESERVED_USERNAMES = new Set([
  "admin",
  "administrator",
  "api",
  "about",
  "contribute",
  "dashboard",
  "datasets",
  "slod",
  "sources",
  "support",
  "system",
  "root",
  "me",
  "new",
  "edit",
  "settings",
]);
