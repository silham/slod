import "server-only";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { cacheLife } from "next/cache";
import { routing, type Locale } from "@/i18n/routing";

/**
 * Long-form editorial pages live as Markdown under content/<locale>/, separate
 * from UI strings. A missing translation falls back to the default locale.
 */

export { POLICY_SLUGS, isPolicySlug, type PolicySlug } from "./policy-slugs";

export type ContentPage = { title: string; summary: string | null; body: string };

const CONTENT_ROOT = path.join(process.cwd(), "content");
const SAFE_NAME = /^[a-z0-9-]+(\/[a-z0-9-]+)?$/;

export async function loadContentPage(locale: Locale, name: string): Promise<ContentPage | null> {
  "use cache";
  cacheLife("max");

  if (!SAFE_NAME.test(name)) return null;
  for (const candidate of new Set([locale, routing.defaultLocale])) {
    try {
      const raw = await readFile(path.join(CONTENT_ROOT, candidate, `${name}.md`), "utf8");
      return parseContent(raw);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
  }
  return null;
}

/** First "# " line is the title; the first paragraph after it is the summary. */
export function parseContent(raw: string): ContentPage {
  const lines = raw.replace(/\r\n/g, "\n").split("\n");
  const titleIndex = lines.findIndex((l) => l.startsWith("# "));
  const title = titleIndex >= 0 ? lines[titleIndex]!.slice(2).trim() : "";
  const rest = (titleIndex >= 0 ? lines.slice(titleIndex + 1) : lines).join("\n").trim();
  const firstParagraph = rest.split(/\n{2,}/)[0]?.trim() ?? "";
  const summary = firstParagraph && !/^[#>|*-]/.test(firstParagraph) ? firstParagraph.replace(/\s+/g, " ") : null;
  return { title, summary, body: rest };
}
