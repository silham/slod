/**
 * SLOD roles (spec §12). Ordered: each role includes the permissions of the
 * roles before it. "visitor" is the absence of a session and is never stored.
 */
export const ROLES = ["visitor", "contributor", "reviewer", "editor", "admin", "super_admin"] as const;
export type Role = (typeof ROLES)[number];
export type StoredRole = Exclude<Role, "visitor">;

export const STORED_ROLES = ROLES.filter((r): r is StoredRole => r !== "visitor");

export function roleRank(role: Role): number {
  return ROLES.indexOf(role);
}

export function isRole(value: unknown): value is Role {
  return typeof value === "string" && (ROLES as readonly string[]).includes(value);
}

/** Unknown or missing stored roles degrade to the least privileged signed-in role. */
export function normalizeRole(value: unknown): StoredRole {
  return isRole(value) && value !== "visitor" ? value : "contributor";
}

export function hasAtLeast(role: Role, minimum: Role): boolean {
  return roleRank(role) >= roleRank(minimum);
}
