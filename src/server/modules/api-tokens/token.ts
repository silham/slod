import { createHash, randomBytes } from "node:crypto";

/**
 * Personal access tokens for the submission API.
 *
 * A token is `slod_pat_` plus 32 random bytes (base64url, 43 characters). With
 * 256 bits of randomness a plain SHA-256 is enough to store: there is nothing
 * to brute-force, and lookup is by the unique hash index. The fixed prefix lets
 * secret scanners recognise a leaked token.
 */

export const TOKEN_PREFIX = "slod_pat_";
const BODY_LENGTH = 43;
const TOKEN_PATTERN = new RegExp(`^${TOKEN_PREFIX}[A-Za-z0-9_-]{${BODY_LENGTH}}$`);
/** Characters of the random part kept so a user can tell their tokens apart. */
const DISPLAY_CHARS = 6;

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function generateToken(): { token: string; hash: string; displayPrefix: string } {
  const body = randomBytes(32).toString("base64url");
  const token = `${TOKEN_PREFIX}${body}`;
  return { token, hash: hashToken(token), displayPrefix: `${TOKEN_PREFIX}${body.slice(0, DISPLAY_CHARS)}` };
}

export function looksLikeToken(value: string): boolean {
  return TOKEN_PATTERN.test(value);
}

export type ParsedAuthorization = { kind: "missing" } | { kind: "malformed" } | { kind: "token"; token: string };

/**
 * Read an `Authorization: Bearer …` header. The scheme name is case-insensitive
 * and exactly one space separates it from the token. Anything that cannot be one
 * of our tokens is "malformed" without touching the database.
 */
export function parseAuthorization(header: string | null | undefined): ParsedAuthorization {
  if (header == null || header.trim() === "") return { kind: "missing" };
  const match = /^bearer ([^\s]+)$/i.exec(header);
  if (!match || !looksLikeToken(match[1]!)) return { kind: "malformed" };
  return { kind: "token", token: match[1]! };
}

/** A ban applies until its expiry, if it has one. */
export function isSuspended(user: { banned?: boolean | null; banExpires?: Date | null }, now: Date = new Date()): boolean {
  if (!user.banned) return false;
  return !user.banExpires || user.banExpires.getTime() > now.getTime();
}
