import { expect, test } from "@playwright/test";
import { expectNoA11yViolations } from "./a11y";

test.describe("signed-in session", () => {
  test.use({ storageState: "playwright/.auth/contributor.json" });

  test("a signed-in contributor reaches the dashboard", async ({ page }) => {
    await page.goto("/dashboard");
    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Your dashboard");
    await expectNoA11yViolations(page);
  });
});

test("wrong password shows an error and does not sign in", async ({ page }) => {
  await page.goto("/sign-in");
  await page.getByLabel("Email address").fill("e2e-contributor@example.test");
  await page.getByLabel("Password").fill("definitely-wrong-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByText("Email or password is incorrect.")).toBeVisible();
  await expect(page).toHaveURL(/\/sign-in/);
});
