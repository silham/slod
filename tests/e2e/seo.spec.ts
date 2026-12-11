import { expect, test, type Page } from "@playwright/test";
import { expectNoA11yViolations } from "./a11y";

const DATASET = "sri-lanka-vegetable-prices";
const ARCHIVED = "paddy-production-by-season";

async function meta(page: Page) {
  const content = (selector: string) => page.locator(selector).first().getAttribute("content");
  return {
    title: await page.title(),
    description: await content('meta[name="description"]'),
    canonical: await page.locator('link[rel="canonical"]').first().getAttribute("href"),
    robots: (await page.locator('meta[name="robots"]').count()) ? await content('meta[name="robots"]') : null,
    ogTitle: await content('meta[property="og:title"]'),
  };
}

/** One page of each public route type: title, description, canonical and Open Graph title. */
const ROUTES = [
  { path: "/", canonical: "/" },
  { path: "/datasets", canonical: "/datasets" },
  { path: `/datasets/${DATASET}`, canonical: `/datasets/${DATASET}` },
  { path: "/categories", canonical: "/categories" },
  { path: "/categories/agriculture", canonical: "/categories/agriculture" },
  { path: "/sources", canonical: "/sources" },
  { path: "/contributors", canonical: "/contributors" },
  { path: "/contribute", canonical: "/contribute" },
  { path: "/about", canonical: "/about" },
  { path: "/developers", canonical: "/developers" },
  { path: "/policies/terms", canonical: "/policies/terms" },
];

test.describe("page metadata", () => {
  for (const route of ROUTES) {
    test(`${route.path} has title, description, canonical and og:title`, async ({ page }) => {
      await page.goto(route.path);
      const m = await meta(page);
      expect(m.title).toContain("SLOD");
      expect(m.description?.length ?? 0).toBeGreaterThan(20);
      expect(new URL(m.canonical!).pathname).toBe(route.canonical);
      // og:title is the page title, with or without the site suffix (dataset pages share the bare name).
      expect([m.title, m.title.replace(/ · SLOD$/, "")]).toContain(m.ogTitle);
      expect(m.robots ?? "").not.toContain("noindex");
    });
  }

  test("filtered and paged listings are noindex but followable, with the plain listing as canonical", async ({ page }) => {
    for (const path of ["/datasets?q=prices", "/datasets?category=agriculture", "/datasets?page=2"]) {
      await page.goto(path);
      const m = await meta(page);
      expect(m.robots, path).toContain("noindex");
      expect(m.robots, path).not.toContain("nofollow");
      expect(new URL(m.canonical!).pathname, path).toBe("/datasets");
    }
  });
});

test.describe("crawler files", () => {
  test("robots.txt keeps crawlers out of private areas and points at the sitemap", async ({ request }) => {
    const body = await (await request.get("/robots.txt")).text();
    for (const path of ["/admin", "/dashboard", "/submit", "/api/"]) expect(body).toContain(`Disallow: ${path}`);
    expect(body).toMatch(/Sitemap: https?:\/\/\S+\/sitemap\.xml/);
  });

  test("sitemap lists published datasets only", async ({ request }) => {
    const res = await request.get("/sitemap.xml");
    expect(res.status()).toBe(200);
    const xml = await res.text();
    expect(xml).toContain(`/datasets/${DATASET}</loc>`);
    expect(xml).not.toContain(`/datasets/${ARCHIVED}<`);
    expect(xml).not.toMatch(/\/(admin|dashboard|submit)\b/);
  });
});

test.describe("sitemap URLs", () => {
  test("every listed URL loads and is indexable", async ({ request, isMobile }) => {
    test.skip(isMobile, "checked once, on desktop");
    const xml = await (await request.get("/sitemap.xml")).text();
    // Datasets made by other e2e specs come and go during the run (and `pnpm e2e:users` deletes them
    // directly in the database, bypassing the cache refresh the app's own actions trigger), so skip them.
    const paths = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)]
      .map((m) => new URL(m[1]!).pathname)
      .filter((p) => !p.startsWith("/datasets/e2e-"));
    expect(paths.length).toBeGreaterThan(20);
    for (const path of paths) {
      const res = await request.get(path);
      expect(res.status(), path).toBe(200);
      expect(await res.text(), path).not.toMatch(/<meta name="robots" content="[^"]*noindex/);
    }
  });
});

test.describe("public API", () => {
  test("serves published datasets and the error envelope", async ({ request }) => {
    const list = await request.get("/api/v1/datasets?q=vegetab");
    expect(list.status()).toBe(200);
    const body = (await list.json()) as { data: { slug: string }[] };
    expect(body.data.map((d) => d.slug)).toContain(DATASET);

    const archived = await request.get(`/api/v1/datasets/${ARCHIVED}`);
    expect(archived.status()).toBe(404);
    expect(await archived.json()).toMatchObject({ error: { code: "not_found" } });

    expect((await request.get("/api/v1/no-such-endpoint")).status()).toBe(404);
    expect((await request.post("/api/v1/datasets")).status()).toBe(405);
    expect((await request.get("/api/v1/datasets?unknown=1")).status()).toBe(400);
  });

  test("the OpenAPI document and the docs redirect are served", async ({ request }) => {
    const spec = await request.get("/api/v1/openapi.json");
    expect(spec.status()).toBe(200);
    expect(((await spec.json()) as { openapi: string }).openapi).toBe("3.1.0");
    const docs = await request.get("/api/docs", { maxRedirects: 0 });
    expect(docs.status()).toBe(308);
    expect(docs.headers().location).toMatch(/\/developers$/);
  });

  test("the developers page lists the endpoints and is accessible", async ({ page }) => {
    await page.goto("/developers");
    await expect(page.getByRole("heading", { level: 1, name: "Public API" })).toBeVisible();
    await expect(page.getByRole("heading", { name: /^GET \/datasets\/\{slug\}\/versions/ })).toBeVisible();
    await expectNoA11yViolations(page);
  });
});
