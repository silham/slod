import { expect, test as setup } from "@playwright/test";
import { E2E_PASSWORD, E2E_USERS } from "../../scripts/e2e-user-list";

/**
 * Signs each e2e account in through the real sign-in form and saves its
 * session. Accounts are created by `pnpm e2e:users` (run before the suite).
 */
for (const user of E2E_USERS) {
  setup(`sign in as ${user.key}`, async ({ page }) => {
    await page.goto("/sign-in?next=%2Fdashboard");
    await page.getByLabel("Email address").fill(user.email);
    await page.getByLabel("Password").fill(E2E_PASSWORD);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page.getByText(user.name)).toBeVisible();
    await page.context().storageState({ path: `playwright/.auth/${user.key}.json` });
  });
}
