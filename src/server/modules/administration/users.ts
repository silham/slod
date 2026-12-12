import "server-only";
import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { can, canAssignRole, type Actor } from "@/server/authz/policy";
import { hasAtLeast, normalizeRole, roleRank, STORED_ROLES, type StoredRole } from "@/server/authz/roles";
import { db } from "@/server/db";
import { recordAudit } from "@/server/lib/audit";
import { fail, isUuid, type Result } from "@/server/modules/contributions/service";

/**
 * User administration. Rules, all enforced here:
 *  - nobody changes their own role or suspends themselves;
 *  - an admin manages only users ranked below them; super admins manage anyone;
 *  - a role may be granted only within `canAssignRole`;
 *  - the last active super admin can be neither demoted nor suspended.
 * Suspension bans the account and ends its sessions in one transaction.
 */

export const USER_PAGE_SIZE = 25;

export async function listUsers(actor: Actor, options: { q?: string; role?: StoredRole; page?: number } = {}) {
  if (!actor || !can(actor, "user.manage")) return { items: [], total: 0, page: 1, pageCount: 0 };
  const q = options.q?.trim().slice(0, 200);
  const where: Prisma.UserWhereInput = {
    ...(options.role ? { role: options.role } : {}),
    ...(q
      ? {
          OR: [
            { name: { contains: q, mode: "insensitive" } },
            { email: { contains: q, mode: "insensitive" } },
            { profile: { username: { contains: q, mode: "insensitive" } } },
          ],
        }
      : {}),
  };
  const total = await db.user.count({ where });
  const pageCount = Math.ceil(total / USER_PAGE_SIZE);
  const page = Math.min(Math.max(1, options.page ?? 1), Math.max(1, pageCount));
  const rows = await db.user.findMany({
    where,
    orderBy: [{ createdAt: "desc" }, { id: "asc" }],
    skip: (page - 1) * USER_PAGE_SIZE,
    take: USER_PAGE_SIZE,
    select: {
      id: true,
      name: true,
      email: true,
      emailVerified: true,
      role: true,
      banned: true,
      createdAt: true,
      profile: { select: { username: true, affiliationText: true, affiliationVerifiedAt: true } },
      _count: { select: { submissions: true } },
    },
  });
  return { items: rows.map((u) => ({ ...u, role: normalizeRole(u.role), banned: Boolean(u.banned) })), total, page, pageCount };
}

export async function getAdminUser(actor: Actor, id: string) {
  if (!actor || !can(actor, "user.manage") || !isUuid(id)) return null;
  const u = await db.user.findUnique({
    where: { id },
    select: {
      id: true,
      name: true,
      email: true,
      emailVerified: true,
      role: true,
      banned: true,
      banReason: true,
      createdAt: true,
      profile: {
        select: { id: true, username: true, displayName: true, affiliationText: true, affiliationVerifiedAt: true, isPublic: true },
      },
      _count: { select: { submissions: true, sessions: true } },
    },
  });
  if (!u) return null;
  const role = normalizeRole(u.role);
  return {
    ...u,
    role,
    banned: Boolean(u.banned),
    manageable: canManage(actor, u.id, role),
    assignable: STORED_ROLES.filter((r) => canAssignRole(actor, r)),
  };
}

function canManage(actor: NonNullable<Actor>, targetId: string, targetRole: StoredRole): boolean {
  if (actor.userId === targetId) return false;
  if (actor.role === "super_admin") return true;
  return roleRank(targetRole) < roleRank(actor.role);
}

async function isLastSuperAdmin(userId: string): Promise<boolean> {
  const others = await db.user.count({
    where: { role: "super_admin", id: { not: userId }, OR: [{ banned: false }, { banned: null }] },
  });
  return others === 0;
}

async function loadTarget(actor: NonNullable<Actor>, id: string) {
  const u = await db.user.findUnique({ where: { id }, select: { id: true, role: true, banned: true } });
  if (!u) return null;
  return { ...u, role: normalizeRole(u.role), banned: Boolean(u.banned) };
}

export async function setUserRole(actor: Actor, id: string, rawRole: unknown): Promise<Result> {
  if (!actor || !can(actor, "user.set_role") || !isUuid(id)) return fail("notFound");
  const role = z.enum(STORED_ROLES).safeParse(rawRole);
  if (!role.success) return fail("invalid", "role");
  const target = await loadTarget(actor, id);
  if (!target) return fail("notFound");
  if (actor.userId === id) return fail("notYourself");
  if (!canManage(actor, id, target.role)) return fail("forbidden");
  if (!canAssignRole(actor, role.data)) return fail("forbidden", "role");
  if (target.role === role.data) return { ok: true };
  if (target.role === "super_admin" && (await isLastSuperAdmin(id))) return fail("lastSuperAdmin");
  await db.$transaction(async (tx) => {
    const updated = await tx.user.updateMany({ where: { id, role: target.role }, data: { role: role.data } });
    if (updated.count !== 1) throw new Error("Role changed concurrently");
    await recordAudit(tx, {
      actorId: actor.userId,
      action: "user.role_change",
      entityType: "user",
      entityId: id,
      before: { role: target.role },
      after: { role: role.data },
    });
  });
  return { ok: true };
}

const reasonSchema = z.string().trim().min(3, "tooShort").max(1_000, "tooLong");

export async function setUserSuspended(actor: Actor, id: string, suspended: boolean, rawReason: unknown): Promise<Result> {
  if (!actor || !can(actor, "user.manage") || !isUuid(id)) return fail("notFound");
  const reason = suspended ? reasonSchema.safeParse(rawReason) : null;
  if (reason && !reason.success) return { ok: false, errors: { reason: reason.error.issues[0]?.message ?? "invalid" } };
  const target = await loadTarget(actor, id);
  if (!target) return fail("notFound");
  if (actor.userId === id) return fail("notYourself");
  if (!canManage(actor, id, target.role)) return fail("forbidden");
  if (target.banned === suspended) return { ok: true };
  if (suspended && target.role === "super_admin" && (await isLastSuperAdmin(id))) return fail("lastSuperAdmin");
  await db.$transaction(async (tx) => {
    await tx.user.update({
      where: { id },
      data: suspended ? { banned: true, banReason: reason!.data, banExpires: null } : { banned: false, banReason: null, banExpires: null },
    });
    // Sessions are read from the database on every request: deleting them signs the user out everywhere.
    if (suspended) {
      await tx.session.deleteMany({ where: { userId: id } });
      // API tokens are another way in: revoke them too (authentication also refuses suspended users).
      await tx.apiToken.updateMany({ where: { userId: id, revokedAt: null }, data: { revokedAt: new Date() } });
    }
    await recordAudit(tx, {
      actorId: actor.userId,
      action: suspended ? "user.suspend" : "user.unsuspend",
      entityType: "user",
      entityId: id,
      before: { banned: target.banned },
      after: { banned: suspended },
      ...(suspended ? { metadata: { reason: reason!.data } } : {}),
    });
  });
  return { ok: true };
}

/** Mark a contributor's stated affiliation as checked (or withdraw that). Shown publicly as verified. */
export async function setAffiliationVerified(actor: Actor, id: string, verified: boolean): Promise<Result> {
  if (!actor || !can(actor, "user.manage") || !isUuid(id)) return fail("notFound");
  const profile = await db.contributorProfile.findUnique({
    where: { userId: id },
    select: { id: true, affiliationText: true, affiliationVerifiedAt: true },
  });
  if (!profile) return fail("notFound");
  if (verified && !profile.affiliationText) return fail("noAffiliation");
  if (Boolean(profile.affiliationVerifiedAt) === verified) return { ok: true };
  await db.$transaction(async (tx) => {
    await tx.contributorProfile.update({ where: { id: profile.id }, data: { affiliationVerifiedAt: verified ? new Date() : null } });
    await recordAudit(tx, {
      actorId: actor.userId,
      action: verified ? "user.affiliation_verify" : "user.affiliation_unverify",
      entityType: "user",
      entityId: id,
      after: { affiliation: profile.affiliationText },
    });
  });
  return { ok: true };
}

export function isStaffRole(role: StoredRole): boolean {
  return hasAtLeast(role, "reviewer");
}
