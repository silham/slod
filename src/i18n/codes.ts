/**
 * Translating codes that arrive at runtime (error codes from the server or the
 * worker, warning codes from adapters). Message keys are statically typed, so
 * a runtime string must be checked with `has` before use; unknown codes fall
 * back to a known key instead of showing a raw code.
 */
type Translator = { (key: never, values?: never): string; has(key: never): boolean };
type Loose = { (key: string, values?: Record<string, string | number>): string; has(key: string): boolean };

export function codeText(t: Translator, code: string | null | undefined, fallback: string): string {
  const loose = t as unknown as Loose;
  return code && loose.has(code) ? loose(code) : loose(fallback);
}

export function hasCode(t: Translator, code: string | null | undefined): code is string {
  return Boolean(code) && (t as unknown as Loose).has(code as string);
}
