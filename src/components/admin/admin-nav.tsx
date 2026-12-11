import { can, type Action } from "@/server/authz";
import { getActor } from "@/server/auth/session";
import { AdminNavLinks, type AdminNavKey } from "./admin-nav-links";

/** Admin sections and the permission each needs. Hiding links is cosmetic: every page checks access itself. */
const SECTIONS: { key: AdminNavKey; href: string; action: Action }[] = [
  { key: "overview", href: "/admin", action: "submission.review" },
  { key: "submissions", href: "/admin/submissions", action: "submission.review" },
  { key: "datasets", href: "/admin/datasets", action: "dataset.edit" },
  { key: "sources", href: "/admin/sources", action: "source.manage" },
  { key: "categories", href: "/admin/categories", action: "category.manage" },
  { key: "users", href: "/admin/users", action: "user.manage" },
  { key: "issues", href: "/admin/issues", action: "issue.manage" },
  { key: "quality", href: "/admin/quality", action: "validation.read" },
  { key: "audit", href: "/admin/audit", action: "audit.read" },
];

export async function AdminNav() {
  const actor = await getActor();
  const items = SECTIONS.filter((s) => can(actor, s.action)).map(({ key, href }) => ({ key, href }));
  if (!items.length) return null;
  return <AdminNavLinks items={items} />;
}
