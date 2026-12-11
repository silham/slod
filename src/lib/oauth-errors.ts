/** OAuth failures with their own message. Anything else in `?error=` gets the generic one, and is never shown. */
const KNOWN = [
  "access_denied",
  "account_not_linked",
  "unable_to_link_account",
  "account_already_linked_to_different_user",
  "email_does_not_match",
  "email_not_found",
] as const;

export type OAuthErrorKey = (typeof KNOWN)[number] | "generic";

export function oauthErrorKey(code: string | null | undefined): OAuthErrorKey | null {
  if (!code) return null;
  return (KNOWN as readonly string[]).includes(code) ? (code as OAuthErrorKey) : "generic";
}
