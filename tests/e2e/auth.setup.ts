import { expect, test as setup, type Page } from "@playwright/test";
import { E2E_PASSWORD, E2E_USERS } from "../../scripts/e2e-user-list";

/**
 * Signs each e2e account in through the real sign-in form and saves its
 * session. Accounts are created by `pnpm e2e:users` (run before the suite).
 *
 * Better Auth allows 3 email sign-ins per 10 seconds from one address, so the
 * accounts sign in one at a time and a refused attempt waits out the window.
 */
setup.describe.configure({ mode: "serial" });

async function signIn(page: Page, email: string) {
  for (let attempt = 0; attempt < 3; attempt++) {
    await page.goto("/sign-in?next=%2Fdashboard");
    await page.getByLabel("Email address").fill(email);
    await page.getByLabel("Password").fill(E2E_PASSWORD);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    const outcome = await Promise.race([
      page.waitForURL(/\/dashboard$/).then(() => "ok" as const),
      page
        .getByText("Something went wrong. Please try again.")
        .waitFor()
        .then(() => "refused" as const),
    ]);
    if (outcome === "ok") return;
    await page.waitForTimeout(11_000);
  }
  throw new Error(`Could not sign in as ${email}`);
}

for (const user of E2E_USERS) {
  setup(`sign in as ${user.key}`, async ({ page }) => {
    setup.setTimeout(60_000);
    await signIn(page, user.email);
    await expect(page.getByText(`Welcome, ${user.name}.`)).toBeVisible();
    await page.context().storageState({ path: `playwright/.auth/${user.key}.json` });
  });
}
