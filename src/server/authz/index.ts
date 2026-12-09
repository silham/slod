import "server-only";
import { notFound } from "next/navigation";
import { redirect } from "@/i18n/navigation";
import { asLocale } from "@/i18n/routing";
import { getActor } from "@/server/auth/session";
import { can, type Action, type Actor, type Resource } from "./policy";

export { can, canAssignRole, type Action, type Actor, type Resource } from "./policy";
export { ROLES, STORED_ROLES, hasAtLeast, normalizeRole, type Role, type StoredRole } from "./roles";

export class AuthorizationError extends Error {
  constructor(
    public readonly status: 401 | 403,
    message = status === 401 ? "Authentication required" : "Forbidden",
  ) {
    super(message);
    this.name = "AuthorizationError";
  }
}

/**
 * Guard for server actions and route handlers. Throws AuthorizationError
 * (401 anonymous / 403 insufficient) so callers can map it to a response.
 */
export async function authorize(action: Action, resource?: Resource): Promise<NonNullable<Actor> | null> {
  const actor = await getActor();
  if (can(actor, action, resource)) return actor;
  throw new AuthorizationError(actor ? 403 : 401);
}

/**
 * Guard for pages. Anonymous visitors are sent to sign-in; signed-in users
 * without permission get a 404 so restricted areas are not advertised.
 */
export async function requirePageAccess(
  action: Action,
  options: { returnTo: string; locale?: string; resource?: Resource },
): Promise<NonNullable<Actor>> {
  const actor = await getActor();
  if (!actor) {
    redirect({
      href: { pathname: "/sign-in", query: { next: options.returnTo } },
      locale: asLocale(options.locale),
    });
  }
  if (!can(actor, action, options.resource)) notFound();
  return actor as NonNullable<Actor>;
}
