import { describe, expect, it } from "vitest";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { POLICY_SLUGS, isPolicySlug, parseContent } from "@/server/modules/content/pages";

describe("parseContent", () => {
  it("extracts the title and summary paragraph", () => {
    const page = parseContent("# Title\n\nFirst line\ncontinues.\n\n## Section\n\nBody");
    expect(page.title).toBe("Title");
    expect(page.summary).toBe("First line continues.");
    expect(page.body.startsWith("First line")).toBe(true);
  });

  it("has no summary when the body starts with a heading or list", () => {
    expect(parseContent("# T\n\n## H\n\ntext").summary).toBeNull();
    expect(parseContent("# T\n\n- item").summary).toBeNull();
  });
});

describe("policy content", () => {
  it("has an English page with a title for every policy slug", async () => {
    for (const slug of POLICY_SLUGS) {
      const raw = await readFile(path.join(process.cwd(), "content/en/policies", `${slug}.md`), "utf8");
      expect(parseContent(raw).title.length, slug).toBeGreaterThan(0);
    }
  });

  it("rejects unknown slugs", () => {
    expect(isPolicySlug("terms")).toBe(true);
    expect(isPolicySlug("../../etc/passwd")).toBe(false);
  });
});
