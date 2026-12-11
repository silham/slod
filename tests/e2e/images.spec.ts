import { expect, test } from "@playwright/test";
import sharp from "sharp";
import { expectNoA11yViolations } from "./a11y";

/**
 * Featured images through the browser: the upload goes through a server
 * action, is stored as WebP and served back. Opt-in like the other upload
 * tests: E2E_STORAGE=1 with an S3 gateway running.
 */

test.use({ storageState: "playwright/.auth/contributor.json" });
test.skip(process.env.E2E_STORAGE !== "1", "needs an S3 gateway (E2E_STORAGE=1)");

test("a contributor adds, sees and removes a featured image", async ({ page, request }) => {
  await page.goto("/submit");
  await page.getByRole("button", { name: "Start with a link" }).click();
  await expect(page).toHaveURL(/\/submit\/[0-9a-f-]{36}$/);
  await page.getByRole("button", { name: "Continue" }).click(); // the image is part of the description step
  const section = page.getByRole("region", { name: "Featured image (optional)" });
  const preview = section.locator("img");
  await expect(preview).toHaveAttribute("src", /\/images\/defaults\/\d\.webp/);

  // Larger than the 1 MB server-action default, so the raised limit is exercised.
  const noise = await sharp({
    create: { width: 1400, height: 1000, channels: 3, background: "#888888", noise: { type: "gaussian", mean: 128, sigma: 60 } },
  })
    .png()
    .toBuffer();
  expect(noise.length).toBeGreaterThan(1024 * 1024);
  await section.getByLabel("Image file").setInputFiles({ name: "photo.png", mimeType: "image/png", buffer: noise });
  await expect(preview).toHaveAttribute("src", /\/api\/images\/[0-9a-f-]{36}\.webp/);
  const src = (await preview.getAttribute("src"))!;

  const mine = await page.request.get(src);
  expect(mine.headers()["content-type"]).toBe("image/webp");
  expect(mine.headers()["cache-control"]).toBe("private, no-store");
  expect((await sharp(await mine.body()).metadata()).format).toBe("webp");
  // `request` carries this project's session too; a signed-out visitor gets nothing.
  const anonymous = await request.get(src, { headers: { cookie: "" } });
  expect(anonymous.status()).toBe(404);
  await expectNoA11yViolations(page);

  await section.getByLabel("Image file").setInputFiles({ name: "notes.png", mimeType: "image/png", buffer: Buffer.from("not an image") });
  await expect(section.getByRole("alert")).toContainText("not an image we can read");

  await section.getByRole("button", { name: "Remove image" }).click();
  await expect(preview).toHaveAttribute("src", /\/images\/defaults\//);
  page.on("dialog", (dialog) => void dialog.accept());
  await page.getByRole("button", { name: "Delete draft" }).click();
  await expect(page).toHaveURL(/\/dashboard\/submissions/);
});

test("only administrators manage category images", async ({ browser }, testInfo) => {
  const editor = await browser.newContext({ storageState: "playwright/.auth/editor.json" });
  const refused = await editor.newPage();
  await refused.goto("/admin/categories");
  await expect(refused.getByRole("heading", { name: "Page not found" })).toBeVisible();
  await editor.close();

  const context = await browser.newContext({ storageState: "playwright/.auth/admin.json" });
  const page = await context.newPage();
  await page.goto("/admin/categories");
  // The two browser projects run at once, so each uses its own category.
  const name = testInfo.project.name === "mobile" ? "Education" : "Environment";
  const row = page.getByRole("listitem").filter({ has: page.getByRole("heading", { name, exact: true }) });
  const png = await sharp({ create: { width: 800, height: 600, channels: 3, background: "#28734B" } })
    .png()
    .toBuffer();
  await row.getByLabel(`Image file: ${name}`).setInputFiles({ name: "c.png", mimeType: "image/png", buffer: png });
  await expect(row.locator("img")).toHaveAttribute("src", /\/api\/images\//);
  const src = (await row.locator("img").getAttribute("src"))!;
  expect((await page.request.get(src)).headers()["cache-control"]).toBe("public, max-age=86400");
  await expectNoA11yViolations(page);
  await row.getByRole("button", { name: `Remove image: ${name}` }).click();
  await expect(row.getByText("No image", { exact: true })).toBeVisible();
  await context.close();
});

test("an approved image is reviewed, published and public", async ({ page, browser }, testInfo) => {
  const title = `E2E image dataset ${testInfo.project.name} ${Date.now()}`;
  await page.goto("/submit");
  await page.getByRole("button", { name: "Start with a link" }).click();
  await expect(page).toHaveURL(/\/submit\/[0-9a-f-]{36}$/);
  const id = page.url().split("/").pop()!;

  await page.getByRole("textbox", { name: "Repository or dataset page URL" }).fill(`https://zenodo.org/records/${Date.now() % 1e7}`);
  await page.getByRole("button", { name: "Retrieve metadata" }).click();
  await expect(page.getByText(/Retrieving metadata|Metadata retrieved|could not retrieve/)).toBeVisible();

  await page.getByRole("button", { name: "Continue" }).click();
  const png = await sharp({ create: { width: 1200, height: 800, channels: 3, background: "#173D2C" } })
    .png()
    .toBuffer();
  const section = page.getByRole("region", { name: "Featured image (optional)" });
  await section.getByLabel("Image file").setInputFiles({ name: "p.png", mimeType: "image/png", buffer: png });
  await expect(section.locator("img")).toHaveAttribute("src", /\/api\/images\//);
  const src = (await section.locator("img").getAttribute("src"))!;

  await page.getByLabel("Dataset title").fill(title);
  await page.getByLabel("Short summary").fill("A record used to check featured images end to end.");
  await page.getByLabel("Description").fill("Created by the end-to-end suite to follow an image from upload to the public dataset list.");
  await page.getByRole("combobox", { name: /^Category/ }).selectOption({ label: "Transport" });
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
  await expect(page.getByRole("figure").locator("img")).toHaveAttribute("src", src);

  const editor = await browser.newContext({ storageState: "playwright/.auth/editor.json" });
  const review = await editor.newPage();
  await review.goto(`/admin/submissions/${id}`);
  await expect(review.getByRole("img", { name: "Proposed featured image" })).toHaveAttribute("src", src);
  await expectNoA11yViolations(review);
  for (const box of await review.getByRole("checkbox").all()) await box.check();
  await review.getByLabel("Note to the contributor").fill("The image and metadata are fine.");
  await review.getByRole("combobox", { name: "Verification level" }).selectOption("METADATA_REVIEWED");
  await review.getByRole("button", { name: "Approve and publish" }).click();
  await expect(review.getByText("Approved and published.")).toBeVisible();
  await editor.close();

  // A signed-out visitor sees it in the dataset list and may fetch it.
  const visitor = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  const list = await visitor.newPage();
  await list.goto(`/datasets?q=${encodeURIComponent(title)}`);
  const row = list.getByRole("article").filter({ hasText: title });
  await expect(row.locator("img")).toHaveAttribute("src", src);
  await expect.poll(() => row.locator("img").evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(800);
  const response = await visitor.request.get(src);
  expect(response.status()).toBe(200);
  expect(response.headers()["cache-control"]).toBe("public, max-age=86400");
  await expectNoA11yViolations(list);
  await visitor.close();
});
