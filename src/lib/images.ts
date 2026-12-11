/** Featured images: URL helpers and limits shared by server and browser code. */

export const IMAGE_WIDTH = 800;
export const IMAGE_HEIGHT = 450;
/** Largest file accepted for upload. Only the re-encoded WebP is stored. */
export const IMAGE_MAX_BYTES = 4 * 1024 * 1024;
export const IMAGE_ACCEPT = "image/jpeg,image/png,image/webp,image/avif,image/gif";

export const DEFAULT_IMAGE_COUNT = 6;

/** "images/<uuid>.webp" -> the route that serves it. */
export function storedImageSrc(key: string): string {
  return `/api/images/${key.slice(key.lastIndexOf("/") + 1)}`;
}

/**
 * A built-in image for a record with none. Chosen from the id, so it looks
 * random across datasets but never changes between renders or visits.
 */
export function defaultImageSrc(id: string): string {
  let hash = 0;
  for (let i = 0; i < id.length; i++) hash = (hash * 31 + id.charCodeAt(i)) >>> 0;
  return `/images/defaults/${(hash % DEFAULT_IMAGE_COUNT) + 1}.webp`;
}

/** A dataset's preview: its own image, else its category's, else a default. */
export function datasetImageSrc(id: string, imageKey: string | null, categoryImageKey: string | null): string {
  const key = imageKey ?? categoryImageKey;
  return key ? storedImageSrc(key) : defaultImageSrc(id);
}
