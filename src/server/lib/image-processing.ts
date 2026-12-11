import "server-only";
import sharp from "sharp";
import { IMAGE_HEIGHT, IMAGE_WIDTH } from "@/lib/images";

/** Decoded pixel cap: a small file can still expand into a huge bitmap. */
const MAX_INPUT_PIXELS = 40_000_000;
/** Raster photo and graphic formats only. SVG is refused: it is a document, not a bitmap. */
const ACCEPTED_FORMATS = new Set(["jpeg", "png", "webp", "heif", "gif"]);

/**
 * Re-encode an upload as the one WebP that gets stored: oriented, cropped to
 * 16:9, flattened onto white and stripped of metadata (EXIF can carry a
 * location). Returns null when the bytes are not a readable image.
 */
export async function toFeaturedWebp(input: Uint8Array): Promise<Buffer | null> {
  try {
    const image = sharp(input, { limitInputPixels: MAX_INPUT_PIXELS });
    const { format } = await image.metadata();
    if (!format || !ACCEPTED_FORMATS.has(format)) return null;
    return await image
      .rotate()
      .resize(IMAGE_WIDTH, IMAGE_HEIGHT, { fit: "cover", position: "attention" })
      .flatten({ background: "#ffffff" })
      .webp({ quality: 78, effort: 5 })
      .toBuffer();
  } catch {
    return null;
  }
}
