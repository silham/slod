/**
 * Serialise JSON-LD for a <script type="application/ld+json"> tag.
 * Escapes "<" so content cannot close the script element (XSS).
 */
export function jsonLdString(data: unknown): string {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}
