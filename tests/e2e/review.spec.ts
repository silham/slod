import { expect, test } from "@playwright/test";
import { expectNoA11yViolations } from "./a11y";

/**
 * Review flow: a contributor submits a repository link, a reviewer comments
 * (reviewers cannot publish), an editor approves, and the dataset is public.
 * The worker is not needed: an uninspected link can still be submitted.
 */

test.describe.configure({ mode: "serial" });

const title = `E2E reviewed dataset ${Date.now()}`;
let submissionPath = "";
let datasetPath = "";

test("contributor submits a repository link", async ({ browser }) => {
  const context = await browser.newContext({ storageState: "playwright/.auth/contributor.json" });
  const page = await context.newPage();
  await page.goto("/submit");
  await page.getByRole("button", { name: "Start with a link" }).click();
  await expect(page).toHaveURL(/\/submit\/[0-9a-f-]{36}$/);
  const id = page.url().split("/").pop()!;

  await page.getByRole("textbox", { name: "Repository or dataset page URL" }).fill(`https://zenodo.org/records/${Date.now() % 1e7}`);
  await page.getByRole("button", { name: "Retrieve metadata" }).click();
  await expect(page.getByText(/Retrieving metadata|Metadata retrieved|could not retrieve/)).toBeVisible();

  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByLabel("Dataset title").fill(title);
  await page.getByLabel("Short summary").fill("Monthly readings used to test the review workflow.");
  await page.getByLabel("Description").fill("A dataset created by the end-to-end suite to exercise review, approval and publication.");
  await page.getByRole("combobox", { name: /^Category/ }).selectOption({ label: "Transport" }); // not one the catalogue tests filter on
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("combobox", { name: /^Licence/ }).selectOption("CC-BY-4.0");
  await page.getByRole("button", { name: "Continue" }).click();
  // A source already in the registry: picking its name links it, so the reviewer has nothing to match.
  const registered = (await page.locator("datalist option").first().getAttribute("value"))!;
  await page.getByLabel("Source name").fill(registered);
  await expect(page.getByText("Matched to a source already in SLOD.")).toBeVisible();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("button", { name: "Submit for review" }).click();
  await expect(page).toHaveURL(new RegExp(`/dashboard/submissions/${id}`));
  submissionPath = `/admin/submissions/${id}`;

  // Contributors have no admin area.
  await page.goto("/admin");
  await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
  await page.goto(submissionPath);
  await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
  await context.close();
});

test("a reviewer can comment but not publish", async ({ browser }) => {
  const context = await browser.newContext({ storageState: "playwright/.auth/reviewer.json" });
  const page = await context.newPage();
  await page.goto("/admin/submissions");
  await expect(page.getByRole("link", { name: title, exact: true })).toBeVisible();
  await expectNoA11yViolations(page);
  await page.getByRole("link", { name: title, exact: true }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(title);
  await expect(page.getByRole("button", { name: "Approve and publish" })).toHaveCount(0);
  await expectNoA11yViolations(page);

  // A change request needs a note for the contributor.
  await page.getByRole("button", { name: "Request changes" }).click();
  await expect(page.getByText("Write a note for the contributor.")).toBeVisible();

  await page.getByLabel("Internal note").fill("Checked the licence on the record page.");
  await page.getByRole("button", { name: "Save comment" }).click();
  await expect(page.getByText("Comment saved.")).toBeVisible();
  await expect(page.getByText("Checked the licence on the record page.")).toBeVisible();
  await context.close();
});

test("an editor approves and the dataset is public", async ({ browser }) => {
  const context = await browser.newContext({ storageState: "playwright/.auth/editor.json" });
  const page = await context.newPage();
  await page.goto(submissionPath);
  await page.getByLabel("Note to the contributor").fill("Thank you. The metadata matches the source.");
  await page.getByRole("button", { name: "Approve and publish" }).click();
  await expect(page.getByText("Confirm this item before approving.").first()).toBeVisible();
  await expect(page.getByLabel("Note to the contributor")).toHaveValue("Thank you. The metadata matches the source.");

  for (const box of await page.getByRole("checkbox").all()) await box.check();
  await page.getByRole("combobox", { name: "Verification level" }).selectOption("METADATA_REVIEWED");
  await page.getByRole("button", { name: "Approve and publish" }).click();
  await expect(page.getByText("Approved and published.")).toBeVisible();

  await page.getByRole("link", { name: "View the published dataset" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(title);
  await page.goto(`/datasets?q=${encodeURIComponent(title)}`);
  await expect(page.getByRole("link", { name: title, exact: true })).toBeVisible();
  await context.close();
});

test("the contributor sees the decision", async ({ browser }) => {
  const context = await browser.newContext({ storageState: "playwright/.auth/contributor.json" });
  const page = await context.newPage();
  await page.goto(submissionPath.replace("/admin/", "/dashboard/"));
  await expect(page.getByText("Thank you. The metadata matches the source.")).toBeVisible();
  await expect(page.getByText("Checked the licence on the record page.")).toHaveCount(0);
  await context.close();
});

test("a signed-in visitor reports a problem and a reviewer resolves it", async ({ browser }) => {
  const report = `The download link returns an error page (${Date.now()}).`;
  const contributor = await browser.newContext({ storageState: "playwright/.auth/contributor.json" });
  const page = await contributor.newPage();
  await page.goto(`/datasets?q=${encodeURIComponent(title)}`);
  await page.getByRole("link", { name: title, exact: true }).click();
  await expect(page).toHaveURL(/\/datasets\/[^/?]+$/);
  datasetPath = new URL(page.url()).pathname;
  await page.getByText("Report a problem", { exact: true }).click();
  await page.getByRole("combobox", { name: "What kind of problem?" }).selectOption("BROKEN_LINK");
  await page.getByRole("textbox", { name: "Details" }).fill(report);
  await page.getByRole("button", { name: "Send report" }).click();
  await expect(page.getByText("Thank you. Reviewers will look at your report.")).toBeVisible();
  await contributor.close();

  const reviewer = await browser.newContext({ storageState: "playwright/.auth/reviewer.json" });
  const admin = await reviewer.newPage();
  await admin.goto("/admin/issues");
  const item = admin.getByRole("listitem").filter({ hasText: report });
  await expect(item).toBeVisible();
  await expectNoA11yViolations(admin);
  await item.getByRole("combobox", { name: "Status" }).selectOption("RESOLVED");
  await item.getByRole("textbox", { name: "Note" }).fill("Link fixed upstream.");
  await item.getByRole("button", { name: "Update" }).click();
  await expect(admin.getByText("Saved.")).toBeVisible();
  await admin.goto("/admin/issues?filter=closed");
  await expect(admin.getByRole("listitem").filter({ hasText: report })).toContainText("Link fixed upstream.");
  await reviewer.close();
});

test("an editor archives and restores the dataset", async ({ browser }) => {
  const context = await browser.newContext({ storageState: "playwright/.auth/editor.json" });
  const page = await context.newPage();
  await page.goto(`/admin/datasets?q=${encodeURIComponent(title)}`);
  await expectNoA11yViolations(page);
  await page.getByRole("link", { name: title, exact: true }).click();
  await expectNoA11yViolations(page);

  await page.getByRole("textbox", { name: "Reason" }).fill("Duplicate record created by the e2e suite.");
  await page.getByRole("button", { name: "Archive dataset" }).click();
  await expect(page.getByText("Dataset archived. It no longer appears on public pages.")).toBeVisible();

  // The public page stops showing the record straight away (not-found content and noindex);
  // the status code becomes 404 once the proxy's short existence cache expires.
  await page.goto(datasetPath);
  await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
  await page.goto(`/datasets?q=${encodeURIComponent(title)}`);
  await expect(page.getByRole("link", { name: title, exact: true })).toHaveCount(0);

  await page.goto(`/admin/datasets?q=${encodeURIComponent(title)}`);
  await page.getByRole("link", { name: title, exact: true }).click();
  await page.getByRole("textbox", { name: "Reason" }).fill("Archived by mistake.");
  await page.getByRole("button", { name: "Restore to the catalogue" }).click();
  await expect(page.getByText("Dataset restored to the catalogue.")).toBeVisible();
  await page.goto(datasetPath);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(title);

  for (const path of ["/admin", "/admin/sources", "/admin/quality"]) {
    await page.goto(path);
    await expectNoA11yViolations(page);
  }
  // Editors do not manage accounts.
  await page.goto("/admin/users");
  await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
  await context.close();
});

test("an editor runs validation and records a finding that appears publicly", async ({ browser }) => {
  const finding = `Row totals match table 3 of the source report (${Date.now()}).`;
  const context = await browser.newContext({ storageState: "playwright/.auth/editor.json" });
  const page = await context.newPage();
  await page.goto(`/admin/datasets?q=${encodeURIComponent(title)}`);
  await page.getByRole("link", { name: title, exact: true }).click();
  const quality = page.getByRole("region", { name: "Quality" });
  await expect(quality).toBeVisible();

  // Approval queued a run; with a worker running it may already have finished, so either answer is right.
  await page.getByRole("button", { name: "Run validation" }).click();
  await expect(page.getByText(/Validation queued|A validation run is already queued/)).toBeVisible();
  await expectNoA11yViolations(page);

  await page.getByRole("combobox", { name: "Result" }).selectOption("WARN");
  await page.getByRole("textbox", { name: "Finding" }).fill(finding);
  await page.getByRole("button", { name: "Record finding" }).click();
  await expect(page.getByText("Finding recorded.", { exact: false })).toBeVisible();

  await page.getByRole("link", { name: "View results" }).first().click();
  await expect(page.getByRole("heading", { level: 1, name: "Validation run" })).toBeVisible();
  await expectNoA11yViolations(page);

  await page.goto(datasetPath);
  const report = page.locator("#quality");
  await expect(report.getByRole("heading", { name: "Reviewer findings" })).toBeVisible();
  await expect(report.getByText(finding)).toBeVisible();
  await expectNoA11yViolations(page);
  await context.close();
});

test("an administrator sees users and the audit log", async ({ browser }) => {
  const context = await browser.newContext({ storageState: "playwright/.auth/admin.json" });
  const page = await context.newPage();
  await page.goto("/admin/users?q=e2e-other");
  await expectNoA11yViolations(page);
  await page.getByRole("link", { name: "E2E Other Contributor" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("E2E Other Contributor");
  await expectNoA11yViolations(page);

  await page.goto("/admin/audit?entityType=dataset");
  await expect(page.getByRole("cell", { name: "Dataset restored" }).first()).toBeVisible();
  await expectNoA11yViolations(page);
  await context.close();
});
