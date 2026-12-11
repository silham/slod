import "server-only";

/**
 * Cloudflare Turnstile, the bot check on sign-up and on "Submit for review".
 * It is on when TURNSTILE_SECRET_KEY is set; the widget needs
 * TURNSTILE_SITE_KEY too, so set both or neither.
 */

const VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
const MAX_TOKEN_LENGTH = 2048;

/** The public key the widget is rendered with, or null when there is none. */
export function turnstileSiteKey(): string | null {
  return process.env.TURNSTILE_SITE_KEY || null;
}

/** Whether this token passes. Fails closed when Cloudflare cannot be reached. */
export async function verifyTurnstile(token: string): Promise<boolean> {
  const secret = process.env.TURNSTILE_SECRET_KEY;
  if (!secret) return true;
  if (!token || token.length > MAX_TOKEN_LENGTH) return false;
  try {
    const response = await fetch(VERIFY_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ secret, response: token }),
      signal: AbortSignal.timeout(10_000),
    });
    const result = (await response.json()) as { success?: boolean };
    return result.success === true;
  } catch (error) {
    console.error("Turnstile verification unavailable", error);
    return false;
  }
}
