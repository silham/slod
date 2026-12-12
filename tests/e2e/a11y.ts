import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";

/** Fail on any WCAG 2.2 A/AA violation axe can detect. */
export async function expectNoA11yViolations(page: Page) {
  // Next streams a page's metadata after its content, so right after a click the page can be visible
  // before its <title>. A page that never gets one still fails here, after the timeout.
  await expect(page).toHaveTitle(/.+/);
  // Buttons fade back in after a save; without transitions, contrast is never measured mid-fade.
  await page.addStyleTag({ content: "*, *::before, *::after { transition: none !important; }" });
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  const summary = results.violations.map((v) => `${v.id} (${v.impact}): ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`);
  expect(summary, summary.join("\n")).toEqual([]);
}
