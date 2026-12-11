import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { DEFAULT_IMAGE_COUNT, datasetImageSrc, defaultImageSrc, IMAGE_HEIGHT, IMAGE_WIDTH } from "@/lib/images";
import { toFeaturedWebp } from "@/server/lib/image-processing";

const solid = (width: number, height: number) => sharp({ create: { width, height, channels: 3, background: "#28734B" } });

describe("featured image processing", () => {
  it("re-encodes any accepted format to one bounded 16:9 WebP", async () => {
    for (const input of [
      await solid(3000, 2000).jpeg().toBuffer(),
      await solid(200, 900).png().toBuffer(),
      await solid(1200, 800).webp({ quality: 100 }).toBuffer(),
    ]) {
      const out = await toFeaturedWebp(input);
      const meta = await sharp(out!).metadata();
      expect([meta.format, meta.width, meta.height]).toEqual(["webp", IMAGE_WIDTH, IMAGE_HEIGHT]);
    }
  });

  it("applies the camera orientation and drops metadata", async () => {
    const input = await solid(900, 1600)
      .withExif({ IFD0: { Copyright: "someone" } })
      .withMetadata({ orientation: 6 })
      .jpeg()
      .toBuffer();
    const meta = await sharp((await toFeaturedWebp(input))!).metadata();
    expect(meta.exif).toBeUndefined();
    expect(meta.orientation).toBeUndefined();
  });

  it("refuses SVG, non-images and truncated files", async () => {
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><script>alert(1)</script></svg>');
    const truncated = (await solid(400, 300).png().toBuffer()).subarray(0, 40);
    for (const input of [svg, Buffer.from("date,value\n2020,1\n"), truncated, Buffer.alloc(0)]) {
      expect(await toFeaturedWebp(input)).toBeNull();
    }
  });
});

describe("dataset preview image", () => {
  it("prefers the dataset's image, then the category's, then a default", () => {
    expect(datasetImageSrc("d1", "images/a.webp", "images/b.webp")).toBe("/api/images/a.webp");
    expect(datasetImageSrc("d1", null, "images/b.webp")).toBe("/api/images/b.webp");
    expect(datasetImageSrc("d1", null, null)).toBe(defaultImageSrc("d1"));
  });

  it("picks the same default for a dataset every time, and spreads across all of them", () => {
    const ids = Array.from({ length: 200 }, () => crypto.randomUUID());
    expect(ids.map(defaultImageSrc)).toEqual(ids.map(defaultImageSrc));
    expect(new Set(ids.map(defaultImageSrc)).size).toBe(DEFAULT_IMAGE_COUNT);
  });
});
