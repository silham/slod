import type { MetadataRoute } from "next";
import { absoluteUrl } from "@/lib/site";
import { getSitemapEntries } from "@/server/modules/catalogue/sitemap";

/** /sitemap.xml — published catalogue records and public pages only. English URLs are unprefixed. */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const entries = await getSitemapEntries();
  return entries.map((e) => ({ url: absoluteUrl(e.path), ...(e.lastModified ? { lastModified: e.lastModified } : {}) }));
}
