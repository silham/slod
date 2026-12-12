import "server-only";
import { z } from "zod";
import { can, type Actor } from "@/server/authz/policy";
import { normalizeRole } from "@/server/authz/roles";
import { db } from "@/server/db";
import { recordAudit } from "@/server/lib/audit";
import { fail, isUuid, type Result } from "@/server/modules/contributions/service";
import { generateToken, hashToken, isSuspended } from "./token";

/**
 * Personal access token service. Like the contribution service, every function
 * takes the actor and checks permission and ownership itself.
 */

export const TOKEN_LIMITS = { activePerUser: 5, nameMax: 100 };
/** Days until expiry for each choice offered in the dashboard; null never expires. */
export const EXPIRY_CHOICES = { "30": 30, "90": 90, "365": 365, never: null } as const;
export type ExpiryChoice = keyof typeof EXPIRY_CHOICES;
export const DEFAULT_EXPIRY: ExpiryChoice = "90";
/** lastUsedAt is written at most this often per token. */
const TOUCH_INTERVAL_MS = 5 * 60_000;

const nameSchema = z.string().trim().min(1, "required").max(TOKEN_LIMITS.nameMax, "tooLong");

const activeWhere = (now: Date) => ({
  revokedAt: null,
  OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
});

export type CreatedToken = { id: string; token: string; displayPrefix: string; expiresAt: Date | null };

export async function createApiToken(actor: Actor, input: { name: unknown; expiresIn?: unknown }): Promise<Result<CreatedToken>> {
  if (!actor || !can(actor, "api_token.manage_own")) return fail("forbidden");
  const name = nameSchema.safeParse(input.name);
  if (!name.success) return fail(name.error.issues[0]?.message ?? "invalid", "name");
  const choice = String(input.expiresIn ?? DEFAULT_EXPIRY);
  if (!Object.hasOwn(EXPIRY_CHOICES, choice)) return fail("invalid", "expiresIn");
  const days = EXPIRY_CHOICES[choice as ExpiryChoice];
  const now = new Date();
  const expiresAt = days === null ? null : new Date(now.getTime() + days * 86_400_000);

  const { token, hash, displayPrefix } = generateToken();
  return db.$transaction(async (tx) => {
    // The cap is checked inside the transaction so two requests cannot both slip under it.
    const active = await tx.apiToken.count({ where: { userId: actor.userId, ...activeWhere(now) } });
    if (active >= TOKEN_LIMITS.activePerUser) return fail("tooManyTokens");
    const row = await tx.apiToken.create({
      data: { userId: actor.userId, name: name.data, tokenHash: hash, displayPrefix, expiresAt },
      select: { id: true },
    });
    // The hash is never written to the audit log.
    await recordAudit(tx, {
      actorId: actor.userId,
      action: "api_token.create",
      entityType: "api_token",
      entityId: row.id,
      metadata: { name: name.data, expiresAt: expiresAt?.toISOString() ?? null },
    });
    return { ok: true as const, id: row.id, token, displayPrefix, expiresAt };
  });
}

export type OwnApiToken = {
  id: string;
  name: string;
  displayPrefix: string;
  createdAt: Date;
  lastUsedAt: Date | null;
  expiresAt: Date | null;
  revokedAt: Date | null;
};

export async function listOwnApiTokens(actor: Actor): Promise<OwnApiToken[]> {
  if (!actor || !can(actor, "dashboard.view")) return [];
  return db.apiToken.findMany({
    where: { userId: actor.userId },
    orderBy: { createdAt: "desc" },
    select: { id: true, name: true, displayPrefix: true, createdAt: true, lastUsedAt: true, expiresAt: true, revokedAt: true },
  });
}

/** Revoking needs only a signed-in contributor: an unverified owner can still switch a token off. */
export async function revokeApiToken(actor: Actor, id: unknown): Promise<Result> {
  if (!actor || !can(actor, "dashboard.view")) return fail("forbidden");
  if (!isUuid(id)) return fail("notFound");
  return db.$transaction(async (tx) => {
    const row = await tx.apiToken.findFirst({ where: { id, userId: actor.userId, revokedAt: null }, select: { id: true, name: true } });
    if (!row) return fail("notFound");
    await tx.apiToken.update({ where: { id: row.id }, data: { revokedAt: new Date() } });
    await recordAudit(tx, {
      actorId: actor.userId,
      action: "api_token.revoke",
      entityType: "api_token",
      entityId: row.id,
      metadata: { name: row.name },
    });
    return { ok: true as const };
  });
}

export type TokenAuth =
  { ok: true; tokenId: string; actor: NonNullable<Actor> } | { ok: false; reason: "invalid" | "revoked" | "expired" | "suspended" };

/**
 * Resolve a raw token to the actor it acts as: the same shape `getActor()` builds
 * from a session, so the services cannot tell the two apart.
 */
export async function authenticateApiToken(raw: string, now: Date = new Date()): Promise<TokenAuth> {
  const row = await db.apiToken.findUnique({
    where: { tokenHash: hashToken(raw) },
    select: {
      id: true,
      expiresAt: true,
      revokedAt: true,
      user: { select: { id: true, role: true, emailVerified: true, banned: true, banExpires: true } },
    },
  });
  if (!row) return { ok: false, reason: "invalid" };
  if (row.revokedAt) return { ok: false, reason: "revoked" };
  if (row.expiresAt && row.expiresAt.getTime() <= now.getTime()) return { ok: false, reason: "expired" };
  if (isSuspended(row.user, now)) return { ok: false, reason: "suspended" };
  return {
    ok: true,
    tokenId: row.id,
    actor: {
      userId: row.user.id,
      role: normalizeRole(row.user.role),
      emailVerified: Boolean(row.user.emailVerified),
      banned: false,
    },
  };
}

/** Record use, at most once per interval, with one conditional write. */
export async function touchApiToken(tokenId: string, now: Date = new Date()): Promise<void> {
  await db.apiToken.updateMany({
    where: { id: tokenId, OR: [{ lastUsedAt: null }, { lastUsedAt: { lt: new Date(now.getTime() - TOUCH_INTERVAL_MS) } }] },
    data: { lastUsedAt: now },
  });
}
