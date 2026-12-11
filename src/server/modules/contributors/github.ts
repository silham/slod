import "server-only";
import { auth } from "@/server/auth/config";
import { can, type Actor } from "@/server/authz/policy";
import { db } from "@/server/db";

/** The actor's connected GitHub account, or null. Never selects tokens. */
export async function getOwnGithubAccount(actor: Actor): Promise<{ username: string | null } | null> {
  if (!actor) return null;
  const account = await db.account.findFirst({
    where: { userId: actor.userId, providerId: "github" },
    orderBy: { createdAt: "desc" },
    select: { providerUsername: true },
  });
  return account ? { username: account.providerUsername } : null;
}

/**
 * Remove the actor's GitHub connection, stored tokens included. Takes no account
 * id, so it can only ever touch the actor's own rows. The user can still sign in
 * with an emailed link, even if GitHub was their only account.
 *
 * Also ends the actor's other sessions: someone who got in and connected their
 * own GitHub must not stay signed in once the owner removes it.
 */
export async function disconnectGithub(actor: Actor, requestHeaders: Headers): Promise<{ ok: boolean }> {
  if (!actor || !can(actor, "profile.edit_own", { ownerId: actor.userId })) return { ok: false };
  await db.account.deleteMany({ where: { userId: actor.userId, providerId: "github" } });
  await auth.api.revokeOtherSessions({ headers: requestHeaders });
  return { ok: true };
}
