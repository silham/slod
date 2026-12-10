import type { MetadataRoute } from "next";
import { absoluteUrl } from "@/lib/site";

/**
 * /robots.txt. Preview and development deployments (VERCEL_ENV other than
 * "production") ask crawlers to stay out entirely, so preview copies of the
 * catalogue never compete with the real one. Account, review and API paths
 * are never crawled; pages are server-side protected regardless.
 */
export default function robots(): MetadataRoute.Robots {
  const deployment = process.env.VERCEL_ENV;
  if (deployment && deployment !== "production") {
    return { rules: { userAgent: "*", disallow: "/" } };
  }
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: ["/admin", "/dashboard", "/submit", "/sign-in", "/sign-up", "/api/"],
    },
    sitemap: absoluteUrl("/sitemap.xml"),
  };
}
