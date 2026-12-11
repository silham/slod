import type { HostingProvider } from "@/generated/prisma/enums";

/**
 * A cheap guess at where a link points, from its host alone. Used as a hint
 * before the worker identifies a repository, and to label the other places a
 * dataset is published. Anything not recognised is plain HTTP.
 */
export function guessProvider(url: URL): HostingProvider {
  const host = url.hostname.replace(/^www\./, "");
  if (host === "huggingface.co" && url.pathname.startsWith("/datasets/")) return "HUGGING_FACE";
  if (host === "github.com") return "GITHUB";
  if (host === "zenodo.org" || (host === "doi.org" && /^\/10\.5281\/zenodo\./i.test(url.pathname))) return "ZENODO";
  return "HTTP";
}

/** `guessProvider` for a string that may not be a URL yet (a field being typed). */
export function guessProviderOf(value: string): HostingProvider | null {
  try {
    const url = new URL(value.trim());
    return url.protocol === "http:" || url.protocol === "https:" ? guessProvider(url) : null;
  } catch {
    return null;
  }
}

/**
 * Two links name the same place when they differ only in case of the host, a
 * trailing slash, a fragment or "www.".
 */
export function sameLink(a: string, b: string): boolean {
  const norm = (v: string) => {
    try {
      const u = new URL(v.trim());
      return `${u.protocol}//${u.hostname.replace(/^www\./, "").toLowerCase()}${u.port ? `:${u.port}` : ""}${u.pathname.replace(/\/+$/, "")}${u.search}`;
    } catch {
      return v.trim();
    }
  };
  return norm(a) === norm(b);
}
