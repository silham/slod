import { expect, test } from "@playwright/test";
import { expectNoA11yViolations } from "./a11y";

/**
 * Personal access tokens: created in the dashboard, shown once, accepted by the
 * API until revoked. The API calls use Node's `fetch`, not the page's request
 * context, so the session cookie cannot be what authenticates them.
 */
test.describe("API tokens", () => {
  test.use({ storageState: "playwright/.auth/contributor.json" });

  test("a token is shown once, works against the API, and stops working when revoked", async ({ page, baseURL }, testInfo) => {
    const name = `e2e ${testInfo.project.name} ${Date.now()}`;
    const api = (token: string) => fetch(new URL("/api/v1/submissions", baseURL), { headers: { authorization: `Bearer ${token}` } });

    await page.goto("/dashboard/tokens");
    await expect(page.getByRole("heading", { level: 1, name: "API tokens" })).toBeVisible();
    await expectNoA11yViolations(page);

    await page.getByLabel("Token name").fill(name);
    await page.getByRole("button", { name: "Create token" }).click();

    const secret = page.getByLabel("Your new token");
    await expect(secret).toBeVisible();
    const token = await secret.inputValue();
    expect(token).toMatch(/^slod_pat_[A-Za-z0-9_-]{43}$/);
    await expectNoA11yViolations(page);

    const accepted = await api(token);
    expect(accepted.status).toBe(200);
    expect(accepted.headers.get("cache-control")).toContain("no-store");

    // It cannot be shown again: only a short prefix is listed.
    await page.reload();
    await expect(page.getByLabel("Your new token")).toHaveCount(0);
    const row = page.getByRole("listitem").filter({ hasText: name });
    await expect(row).toContainText("Active");
    await expect(row).toContainText(token.slice(0, 15));
    await expect(page.getByText(token)).toHaveCount(0);

    await row.getByRole("button", { name: `Revoke ${name}` }).click();
    await expect(row).toContainText("Revoked");
    await expect(row.getByRole("button")).toHaveCount(0);

    const refused = await api(token);
    expect(refused.status).toBe(401);
    expect((await refused.json()).error.code).toBe("unauthorized");
  });

  test("a mistyped name is reported without losing the form", async ({ page }) => {
    await page.goto("/dashboard/tokens");
    await page.getByRole("button", { name: "Create token" }).click();
    await expect(page.getByText("Required.")).toBeVisible();
    await expect(page.getByLabel("Your new token")).toHaveCount(0);
  });
});
