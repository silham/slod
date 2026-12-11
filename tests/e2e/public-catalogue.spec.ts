import { expect, test } from "@playwright/test";
import { expectNoA11yViolations } from "./a11y";

const DATASET = "sri-lanka-vegetable-prices";
const ARCHIVED = "paddy-production-by-season";

test.describe("home", () => {
  test("shows live statistics and the independence notice", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.locator("footer")).toContainText("not an official Government of Sri Lanka service");
    await expectNoA11yViolations(page);
  });

  test("skip link moves focus to the main content", async ({ page, isMobile }) => {
    test.skip(isMobile, "keyboard navigation is checked on desktop");
    await page.goto("/");
    await page.keyboard.press("Tab");
    const skip = page.getByRole("link", { name: "Skip to main content" });
    await expect(skip).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.locator("#main")).toBeFocused();
  });
});

test.describe("theme", () => {
  test.use({ colorScheme: "dark" });

  test("is light by default, even when the system prefers dark", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator("html")).not.toHaveClass(/\bdark\b/);
    // A visitor's explicit choice is still honoured and remembered.
    await page.getByRole("button", { name: "Toggle colour theme" }).click();
    await expect(page.locator("html")).toHaveClass(/\bdark\b/);
    await page.reload();
    await expect(page.locator("html")).toHaveClass(/\bdark\b/);
  });
});

test.describe("dataset discovery", () => {
  test("active filters can be removed one at a time", async ({ page }) => {
    await page.goto("/datasets?q=vegetab&category=agriculture&sort=title");
    await page.getByRole("link", { name: /^Remove filter Category:/ }).click();
    await expect(page).toHaveURL(/\/datasets\?q=vegetab&sort=title$/);
    await page.getByRole("link", { name: /^Remove filter Search:/ }).click();
    await expect(page).toHaveURL(/\/datasets\?sort=title$/);
  });

  test("ranked search matches a partial word", async ({ page }) => {
    await page.goto("/datasets");
    const search = page.getByRole("searchbox", { name: "Search datasets" }).first();
    await search.fill("vegetab");
    await search.press("Enter");
    await expect(page).toHaveURL(/[?&]q=vegetab/);
    await expect(page.getByRole("link", { name: "Sri Lanka Vegetable Prices" })).toBeVisible();
  });

  test("filters and sort live in the URL and survive reload", async ({ page }) => {
    await page.goto("/datasets");
    await page.getByLabel("Category", { exact: true }).selectOption("agriculture");
    await page.getByRole("button", { name: "Apply filters" }).click();
    await expect(page).toHaveURL(/category=agriculture/);
    await page.getByRole("link", { name: "Alphabetical" }).click();
    await expect(page).toHaveURL(/sort=title/);
    await expect(page).toHaveURL(/category=agriculture/);

    const titles = page.locator("main article").getByRole("heading", { level: 2 });
    await expect(titles.first()).toBeVisible();
    const before = await titles.allTextContents();
    expect(before.length).toBeGreaterThan(0);
    expect([...before].sort((a, b) => a.localeCompare(b))).toEqual(before);

    await page.reload();
    await expect(page.getByLabel("Category", { exact: true })).toHaveValue("agriculture");
    await expect(titles).toHaveText(before);
    await expectNoA11yViolations(page);
  });

  test("works without JavaScript", async ({ browser }) => {
    const context = await browser.newContext({ javaScriptEnabled: false });
    const page = await context.newPage();
    await page.goto("/datasets?q=rainfall");
    await expect(page.getByRole("status")).toContainText("dataset");
    await context.close();
  });

  test("archived datasets are not listed", async ({ page }) => {
    await page.goto("/datasets?q=paddy");
    await expect(page.locator(`a[href$="/datasets/${ARCHIVED}"]`)).toHaveCount(0);
  });
});

test.describe("dataset detail", () => {
  test("shows contributor, sources, licence and distributions", async ({ page }) => {
    const response = await page.goto(`/datasets/${DATASET}`);
    expect(response?.status()).toBe(200);
    await expect(page.getByRole("heading", { level: 1, name: "Sri Lanka Vegetable Prices" })).toBeVisible();
    await expect(page.getByText("Contributed by")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Sources", level: 2 })).toBeVisible();
    await expect(page.locator("#sources")).toContainText("Hector Kobbekaduwa");
    await expect(page.locator("#metadata")).toContainText("Licence");
    await expect(page.locator("#distributions a[href^='/api/out/distribution/']").first()).toBeVisible();
    await expect(page.locator("#citation pre")).toContainText("@misc{");
    await expectNoA11yViolations(page);
  });

  test("publishes SEO metadata", async ({ page }) => {
    await page.goto(`/datasets/${DATASET}`);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", new RegExp(`/datasets/${DATASET}$`));
    await expect(page.locator('meta[property="og:title"]')).toHaveAttribute("content", "Sri Lanka Vegetable Prices");
    const jsonLd = JSON.parse((await page.locator('script[type="application/ld+json"]').first().textContent()) ?? "{}");
    expect(jsonLd["@type"]).toBe("Dataset");
    expect(jsonLd.name).toBe("Sri Lanka Vegetable Prices");
  });

  test("archived and unknown datasets return a real 404", async ({ page }) => {
    for (const slug of [ARCHIVED, "does-not-exist"]) {
      const response = await page.goto(`/datasets/${slug}`);
      expect(response?.status(), slug).toBe(404);
    }
    await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
  });
});

test.describe("directories and pages", () => {
  for (const path of [
    "/categories",
    "/categories/agriculture",
    "/sources",
    "/contributors",
    "/contribute",
    "/about",
    "/methodology",
    "/policies/terms",
  ]) {
    test(`${path} renders accessibly`, async ({ page }) => {
      const response = await page.goto(path);
      expect(response?.status()).toBe(200);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await expectNoA11yViolations(page);
    });
  }

  test("unknown records return a real 404", async ({ page }) => {
    for (const path of ["/categories/nope", "/sources/nope", "/contributors/nope", "/policies/nope", "/no/such/page"]) {
      const response = await page.goto(path);
      expect(response?.status(), path).toBe(404);
    }
  });

  test("self-reported affiliations are labelled as unverified", async ({ page }) => {
    // Demo seed: arjun-s lists an affiliation that has not been verified.
    await page.goto("/contributors/arjun-s");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.getByText("Self-reported, not verified")).toBeVisible();
  });
});

test.describe("auth", () => {
  test("signed-in areas redirect anonymous visitors to sign-in", async ({ page }) => {
    await page.goto("/dashboard");
    await expect(page).toHaveURL(/\/sign-in\?next=%2Fdashboard/);
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Sign in");
    await expectNoA11yViolations(page);
  });
});
