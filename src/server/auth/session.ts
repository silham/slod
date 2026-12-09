import "server-only";
import { headers } from "next/headers";
import { cache } from "react";
import { auth } from "./config";
import { normalizeRole } from "@/server/authz/roles";
import type { Actor } from "@/server/authz/policy";

/**
 * The current session, deduplicated per request. Reads request headers, so
 * callers must render inside <Suspense> (Cache Components) and never inside
 * a `use cache` scope.
 */
export const getSession = cache(async () => {
  return auth.api.getSession({ headers: await headers() });
});

/** The current actor for authorization decisions, or null for visitors. */
export const getActor = cache(async (): Promise<Actor> => {
  const session = await getSession();
  if (!session) return null;
  const user = session.user as typeof session.user & { role?: string | null; banned?: boolean | null };
  return {
    userId: user.id,
    role: normalizeRole(user.role),
    emailVerified: Boolean(user.emailVerified),
    banned: Boolean(user.banned),
  };
});
