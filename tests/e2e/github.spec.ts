import { expect, test } from "@playwright/test";
import { E2E_GITHUB_USERNAME } from "../../scripts/e2e-user-list";
import { expectNoA11yViolations } from "./a11y";

/**
 * The parts of GitHub connection a browser can check without GitHub itself.
 * The OAuth callback is covered by tests/integration/github-accounts.test.ts.
 */

test("a failed GitHub sign-in explains why, without echoing the code", async ({ page }) => {
  await page.goto("/sign-in?error=account_not_linked");
  await expect(page.getByText("An account with this email address already exists")).toBeVisible();
  await expectNoA11yViolations(page);

  await page.goto("/sign-in?error=made_up_code");
  await expect(page.getByText("That did not work. Please try again.")).toBeVisible();
  await expect(page.getByText("made_up_code")).toHaveCount(0);
});

test.describe("a connected account", () => {
  test.use({ storageState: "playwright/.auth/reviewer.json" });
  // There is one seeded connection and disconnecting uses it up: one project only.
  test.skip(({ isMobile }) => isMobile);
  // For the same reason a retry could not pass; fail once, with the real error.
  test.describe.configure({ retries: 0 });

  test("is shown on the profile page and can be disconnected", async ({ page }) => {
    // Visit the public page first, so its cached copy has to be expired.
    const publicLink = page.getByRole("link", { name: `GitHub: @${E2E_GITHUB_USERNAME} (connected)` });
    await page.goto("/contributors/e2e-reviewer");
    await expect(publicLink).toBeVisible();

    await page.goto("/dashboard/profile");
    const section = page.getByRole("region", { name: "Connected accounts" });
    await expect(section.getByText(`Connected as @${E2E_GITHUB_USERNAME}`)).toBeVisible();
    await expectNoA11yViolations(page);

    await section.getByRole("button", { name: "Disconnect GitHub" }).click();
    await expect(page.getByText(`Connected as @${E2E_GITHUB_USERNAME}`)).toHaveCount(0);
    await page.reload();
    await expect(page.getByText(`Connected as @${E2E_GITHUB_USERNAME}`)).toHaveCount(0);

    await page.goto("/contributors/e2e-reviewer");
    await expect(page.getByRole("heading", { level: 1 })).toContainText("E2E Reviewer");
    await expect(page.getByText(`@${E2E_GITHUB_USERNAME}`)).toHaveCount(0);
  });
});
