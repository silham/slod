import { hasAtLeast, type Role } from "./roles";

/**
 * The single permission policy. Every server action, route handler and admin
 * loader asks `can(actor, action, resource?)`. Hiding UI is cosmetic only.
 */

export type Actor = {
  userId: string;
  role: Role;
  emailVerified: boolean;
  banned: boolean;
} | null; // null = anonymous visitor

export type Action =
  // public
  | "catalogue.read"
  | "issue.report"
  // contributor
  | "dashboard.view"
  | "submission.create"
  | "submission.read_own"
  | "submission.edit_own"
  | "profile.edit_own"
  | "api_token.manage_own"
  // reviewer
  | "submission.review"
  | "validation.read"
  | "validation.rerun"
  | "issue.manage"
  // editor
  | "dataset.edit"
  | "dataset.publish"
  | "dataset.archive"
  | "dataset.feature"
  | "verification.set"
  | "source.manage"
  // admin
  | "user.manage"
  | "user.set_role"
  | "category.manage"
  | "audit.read"
  // super admin
  | "platform.configure";

const MINIMUM_ROLE: Record<Action, Role> = {
  "catalogue.read": "visitor",
  "issue.report": "visitor",
  "dashboard.view": "contributor",
  "submission.create": "contributor",
  "submission.read_own": "contributor",
  "submission.edit_own": "contributor",
  "profile.edit_own": "contributor",
  "api_token.manage_own": "contributor",
  "submission.review": "reviewer",
  "validation.read": "reviewer",
  "validation.rerun": "reviewer",
  "issue.manage": "reviewer",
  "dataset.edit": "editor",
  "dataset.publish": "editor",
  "dataset.archive": "editor",
  "dataset.feature": "editor",
  "verification.set": "editor",
  "source.manage": "editor",
  "user.manage": "admin",
  "user.set_role": "admin",
  "category.manage": "admin",
  "audit.read": "admin",
  "platform.configure": "super_admin",
};

/** Actions that change state require a verified, non-banned account. */
const READ_ONLY_ACTIONS = new Set<Action>([
  "catalogue.read",
  "issue.report",
  "dashboard.view",
  "submission.read_own",
  "validation.read",
  "audit.read",
]);

/** Owner-scoped actions: the resource must belong to the actor. */
const OWNER_SCOPED = new Set<Action>(["submission.read_own", "submission.edit_own", "profile.edit_own"]);

export type Resource = { ownerId?: string | null };

export function can(actor: Actor, action: Action, resource?: Resource): boolean {
  const role: Role = actor?.role ?? "visitor";
  if (!hasAtLeast(role, MINIMUM_ROLE[action])) return false;
  if (MINIMUM_ROLE[action] === "visitor") return true;
  if (!actor) return false;
  if (actor.banned) return false;
  if (!READ_ONLY_ACTIONS.has(action) && !actor.emailVerified) return false;
  if (OWNER_SCOPED.has(action)) {
    // Staff (reviewer+) may read submissions; editing others' drafts is never allowed.
    if (action === "submission.read_own" && hasAtLeast(role, "reviewer")) return true;
    return resource?.ownerId != null && resource.ownerId === actor.userId;
  }
  return true;
}

/** Role assignment: admins may grant up to editor; only super admins may grant admin roles. */
export function canAssignRole(actor: Actor, target: Role): boolean {
  if (!actor || actor.banned || !actor.emailVerified) return false;
  if (target === "visitor") return false;
  if (actor.role === "super_admin") return true;
  if (actor.role === "admin") return !hasAtLeast(target, "admin");
  return false;
}
