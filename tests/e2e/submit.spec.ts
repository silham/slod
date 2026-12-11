import { expect, test, type Page } from "@playwright/test";
import { expectNoA11yViolations } from "./a11y";

/**
 * Submission flow. Tests that need more than the web app are opt-in so the
 * suite never hangs waiting for a service that is not running:
 *   E2E_STORAGE=1  an S3 gateway with CORS (`pnpm storage:init`): browser upload
 *   E2E_WORKER=1   the worker, ClamAV and outbound network: checks complete
 */
const storage = process.env.E2E_STORAGE === "1";
const worker = process.env.E2E_WORKER === "1";

const CSV = "district,year,rainfall_mm\nColombo,2023,2420\nKandy,2023,1840\nGalle,2023,2310\n";
// The EICAR test file on its own: ClamAV matches it only as a whole file.
const EICAR = "X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*";

async function startSubmission(page: Page, cta: string) {
  await page.goto("/submit");
  await page.getByRole("button", { name: cta }).click();
  await expect(page).toHaveURL(/\/submit\/[0-9a-f-]{36}$/);
  return page.url();
}

/** Open a step of the dataset submission by its URL hash, as a link or the browser's Back button would. */
async function openStep(page: Page, step: string, heading: string) {
  await page.evaluate((h) => {
    window.location.hash = h;
  }, step);
  await expect(page.getByRole("heading", { level: 2, name: heading, exact: typeof heading === "string" })).toBeVisible();
}

async function upload(page: Page, name: string, body: string) {
  await page.locator("#file-upload").setInputFiles({ name, mimeType: "text/csv", buffer: Buffer.from(body) });
  return page.getByRole("listitem").filter({ hasText: name });
}

test.describe("submitting", () => {
  test.use({ storageState: "playwright/.auth/contributor.json" });

  test("start page offers the three submission types", async ({ page }) => {
    await page.goto("/submit");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Submit to SLOD");
    for (const cta of ["Start with a link", "Start an upload", "Suggest a source"]) {
      await expect(page.getByRole("button", { name: cta })).toBeEnabled();
    }
    await expectNoA11yViolations(page);
  });

  test("a draft keeps what was typed and reports what is missing", async ({ page }) => {
    const url = await startSubmission(page, "Start an upload");
    await expectNoA11yViolations(page);

    await openStep(page, "description", "Description");
    const title = page.getByLabel("Dataset title");
    await title.fill("District rainfall 2023");
    await page.getByRole("button", { name: "Save draft" }).click();
    await expect(page.getByText("Draft saved.")).toBeVisible();
    await expect(title).toHaveValue("District rainfall 2023"); // the form is not reset

    await openStep(page, "review", "Review and submit");
    await expect(page.getByText("Still needed before you can submit:")).toBeVisible();
    await page.getByRole("button", { name: "Submit for review" }).click();
    await expect(page.getByText("Some details need attention before this can be submitted.")).toBeVisible();
    // The first step that needs attention opens: here, the files.
    await expect(page.getByRole("heading", { level: 2, name: "Data", exact: true })).toBeVisible();
    await expect(page.getByText("Upload at least one file that passes the checks.")).toBeVisible();
    await openStep(page, "description", "Description");
    await expect(title).toHaveValue("District rainfall 2023");
    await expect(page.getByLabel("Short summary")).toHaveAttribute("aria-invalid", "true");

    await page.goto(`${url}#description`);
    await expect(page.getByLabel("Dataset title")).toHaveValue("District rainfall 2023");
  });

  test("autosave stores edits without a click", async ({ page }) => {
    const url = await startSubmission(page, "Start an upload");
    await openStep(page, "description", "Description");
    await page.getByLabel("Dataset title").fill("Autosaved title");
    await expect(page.getByText("Draft saved.")).toBeVisible({ timeout: 10_000 });
    await page.goto(`${url}#description`);
    await expect(page.getByLabel("Dataset title")).toHaveValue("Autosaved title");
  });

  test("the steps show only what applies, and keep several sources and other platforms", async ({ page }) => {
    const url = await startSubmission(page, "Start with a link");

    // Data: another platform the dataset is published on.
    await page.getByRole("button", { name: "Add a link" }).click();
    await page
      .getByRole("group", { name: "Link 1" })
      .getByLabel("Link", { exact: true })
      .fill("https://www.kaggle.com/datasets/example/lk-vegetable-prices");
    await page.getByRole("group", { name: "Link 1" }).getByLabel("Name (optional)").fill("Kaggle");
    await expect(page.getByText("Recognised as kaggle.com.")).toBeVisible();
    await expectNoA11yViolations(page);
    await page.getByRole("button", { name: "Continue" }).click();

    // Description.
    await expect(page.getByRole("heading", { level: 2, name: "Description", exact: true })).toBeVisible();
    await page.getByLabel("Dataset title").fill("Vegetable wholesale prices");
    await page.getByLabel("Short summary").fill("Weekly wholesale prices of vegetables at the main economic centres.");
    await page
      .getByLabel("Description")
      .fill("Weekly wholesale prices of common vegetables recorded at Sri Lanka's dedicated economic centres.");
    await page.getByLabel(/^Category/).selectOption({ index: 1 });
    await page.getByLabel("Keywords").fill("prices, vegetables");
    await expect(page.getByRole("button", { name: "Remove keyword vegetables" })).toBeVisible();
    await expectNoA11yViolations(page);
    await page.getByRole("button", { name: "Continue" }).click();

    // Licence: details appear only for a licence that is not listed.
    await expect(page.getByRole("heading", { level: 2, name: "Licence", exact: true })).toBeVisible();
    const licence = page.getByLabel("Licence", { exact: false }).first();
    await licence.selectOption("CC-BY-4.0");
    await expect(page.getByLabel("Licence name")).toBeHidden();
    await expect(page.getByLabel("Notes on reuse or redistribution")).toBeHidden();
    await licence.selectOption("custom");
    await expect(page.getByLabel("Licence name")).toBeVisible();
    await licence.selectOption("unknown");
    await expect(page.getByLabel("Licence name")).toBeHidden();
    await expect(page.getByLabel("Notes on reuse or redistribution")).toBeVisible();
    await licence.selectOption("CC-BY-4.0");
    await expectNoA11yViolations(page);
    await page.getByRole("button", { name: "Continue" }).click();

    // Sources: a name and a link each, as many as needed.
    await expect(page.getByRole("heading", { level: 2, name: "Sources", exact: true })).toBeVisible();
    const sources = page.getByRole("group", { name: /^Source \d$/ });
    await sources.nth(0).getByLabel("Source name").fill("Hector Kobbekaduwa Agrarian Research and Training Institute");
    await sources.nth(0).getByLabel("Link").fill("https://www.harti.gov.lk/index.php/en/market-information");
    await page.getByRole("button", { name: "Add another source" }).click();
    await sources.nth(1).getByLabel("Source name").fill("Department of Agriculture");
    await sources.nth(1).getByLabel("Link").fill("https://doa.gov.lk/");
    await expectNoA11yViolations(page);
    await page.getByRole("button", { name: "Continue" }).click();

    // Coverage is optional; the review lists what is still needed.
    await expect(page.getByRole("heading", { level: 2, name: /Coverage and method/ })).toBeVisible();
    await expectNoA11yViolations(page);
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(page.getByRole("heading", { level: 2, name: "Review and submit" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Repository or dataset page URL" })).toBeVisible();
    await expect(page.getByText("Department of Agriculture — https://doa.gov.lk/")).toBeVisible();
    await expectNoA11yViolations(page);

    // Everything was saved on the way.
    await page.getByRole("button", { name: "Save draft" }).click();
    await expect(page.getByText("Draft saved.")).toBeVisible();
    await page.goto(`${url}#sources`);
    await expect(page.getByRole("group", { name: /^Source \d$/ })).toHaveCount(2);
    await expect(page.getByRole("group", { name: "Source 2" }).getByLabel("Source name")).toHaveValue("Department of Agriculture");
    await openStep(page, "data", "Data");
    await expect(page.getByRole("group", { name: "Link 1" }).getByLabel("Name (optional)")).toHaveValue("Kaggle");
    await openStep(page, "licence", "Licence");
    await expect(page.getByLabel("Licence", { exact: false }).first()).toHaveValue("CC-BY-4.0");
  });

  test("a government source suggestion can be drafted", async ({ page }) => {
    await startSubmission(page, "Suggest a source");
    await expect(page.getByRole("button", { name: "Save draft" })).toBeVisible();
    await expectNoA11yViolations(page);
  });

  test("dashboard pages list the contributor's own work", async ({ page }) => {
    await startSubmission(page, "Start with a link");
    for (const path of ["/dashboard", "/dashboard/submissions", "/dashboard/datasets", "/dashboard/profile"]) {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await expect(page).toHaveTitle(/.+/); // the title can stream in after the heading
      await expectNoA11yViolations(page);
    }
    await page.goto("/dashboard/submissions");
    await page.getByRole("link", { name: "Untitled" }).first().click();
    await expect(page).toHaveURL(/\/dashboard\/submissions\/[0-9a-f-]{36}$/);
    await expectNoA11yViolations(page);
  });

  test("another contributor cannot open the submission", async ({ page, browser }) => {
    const url = await startSubmission(page, "Start an upload");
    const secret = `Private draft ${Date.now()}`;
    await openStep(page, "description", "Description");
    await page.getByLabel("Dataset title").fill(secret);
    await page.getByRole("button", { name: "Save draft" }).click();
    await expect(page.getByText("Draft saved.")).toBeVisible();

    const id = url.split("/").pop()!;
    const other = await browser.newContext({ storageState: "playwright/.auth/other.json" });
    const otherPage = await other.newPage();
    for (const path of [`/submit/${id}`, `/dashboard/submissions/${id}`]) {
      // These pages stream, so the status may already be sent as 200 when the
      // ownership check runs; what matters is that nothing is shown.
      await otherPage.goto(path);
      await expect(otherPage.getByRole("heading", { name: "Page not found" })).toBeVisible();
      await expect(otherPage.locator(`meta[name="robots"]`).first()).toHaveAttribute("content", /noindex/);
      expect(await otherPage.content()).not.toContain(secret);
    }
    await other.close();
  });

  test("a CSV uploads from the browser and is checked", async ({ page }) => {
    test.skip(!storage, "needs an S3 gateway (E2E_STORAGE=1)");
    await startSubmission(page, "Start an upload");
    const row = await upload(page, "rainfall.csv", CSV);
    // Reaching QUARANTINED proves the presigned PUT passed the gateway's CORS rules.
    await expect(row).toContainText(/Uploaded, waiting for checks|Being checked|Passed checks/, { timeout: 20_000 });
    if (!worker) return;
    await expect(row).toContainText("Passed checks", { timeout: 60_000 });
    await expect(row).toContainText("3 rows");
    await expect(row).toContainText("3 columns");
  });

  test("an infected file is rejected", async ({ page }) => {
    test.skip(!storage || !worker, "needs storage, the worker and ClamAV (E2E_STORAGE=1 E2E_WORKER=1)");
    await startSubmission(page, "Start an upload");
    const row = await upload(page, "eicar.csv", EICAR);
    await expect(row).toContainText("Rejected", { timeout: 60_000 });
  });

  test("a repository link is inspected by the worker", async ({ page }) => {
    test.skip(!worker, "needs the worker and outbound network (E2E_WORKER=1)");
    await startSubmission(page, "Start with a link");
    await page.getByRole("textbox", { name: /Repository or dataset page URL/ }).fill("https://zenodo.org/records/10337741");
    await page.getByRole("button", { name: "Retrieve metadata" }).click();
    await expect(page.getByText(/Metadata retrieved from/)).toBeVisible({ timeout: 60_000 });
    await openStep(page, "description", "Description");
    await expect(page.getByLabel("Dataset title")).not.toHaveValue("");
    // A licence is never chosen automatically.
    await openStep(page, "licence", "Licence");
    await expect(page.getByLabel("Licence", { exact: false }).first()).toHaveValue("");
  });
});

test.describe("profile visibility", () => {
  test.use({ storageState: "playwright/.auth/other.json" });

  test("making a profile private removes the public page at once", async ({ page, browser }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "changes shared state; run once");
    await page.goto("/dashboard/profile");
    const username = (await page.getByText(/^Username: /).textContent())!.replace("Username: ", "").trim();
    const isPublic = page.getByLabel("Show my profile publicly");
    const anon = await browser.newContext();
    const visitor = await anon.newPage();

    // Wait for the server action itself: "Profile saved." may still be on screen from the previous save.
    const save = async () => {
      const done = page.waitForResponse((r) => r.request().method() === "POST" && r.url().includes("/dashboard/profile"));
      await page.getByRole("button", { name: "Save profile" }).click();
      await done;
      await expect(page.getByText("Profile saved.")).toBeVisible();
    };

    try {
      await isPublic.check();
      await save();
      expect((await visitor.goto(`/contributors/${username}`))?.status()).toBe(200);
      await expect(visitor.getByRole("heading", { level: 1 })).toBeVisible();

      await isPublic.uncheck();
      await save();
      await expect(isPublic).not.toBeChecked();
      await visitor.goto(`/contributors/${username}`);
      await expect(visitor.getByRole("heading", { name: "Page not found" })).toBeVisible();
    } finally {
      await anon.close();
    }
  });
});
