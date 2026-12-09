import { describe, expect, it } from "vitest";
import { can, canAssignRole, type Actor } from "@/server/authz/policy";
import { hasAtLeast, normalizeRole, type StoredRole } from "@/server/authz/roles";

function actor(role: StoredRole, overrides: Partial<NonNullable<Actor>> = {}): NonNullable<Actor> {
  return { userId: `user-${role}`, role, emailVerified: true, banned: false, ...overrides };
}

describe("roles", () => {
  it("orders roles", () => {
    expect(hasAtLeast("editor", "reviewer")).toBe(true);
    expect(hasAtLeast("reviewer", "editor")).toBe(false);
    expect(hasAtLeast("super_admin", "admin")).toBe(true);
  });

  it("normalises unknown stored roles to contributor", () => {
    expect(normalizeRole("admin")).toBe("admin");
    expect(normalizeRole("root")).toBe("contributor");
    expect(normalizeRole(null)).toBe("contributor");
    expect(normalizeRole("visitor")).toBe("contributor");
  });
});

describe("can", () => {
  it("lets anyone read the public catalogue", () => {
    expect(can(null, "catalogue.read")).toBe(true);
    expect(can(actor("contributor"), "catalogue.read")).toBe(true);
  });

  it("denies visitors everything beyond public actions", () => {
    expect(can(null, "submission.create")).toBe(false);
    expect(can(null, "dashboard.view")).toBe(false);
    expect(can(null, "submission.review")).toBe(false);
  });

  it("enforces the minimum role", () => {
    expect(can(actor("contributor"), "submission.create")).toBe(true);
    expect(can(actor("contributor"), "submission.review")).toBe(false);
    expect(can(actor("reviewer"), "submission.review")).toBe(true);
    expect(can(actor("reviewer"), "dataset.publish")).toBe(false);
    expect(can(actor("editor"), "dataset.publish")).toBe(true);
    expect(can(actor("editor"), "user.manage")).toBe(false);
    expect(can(actor("admin"), "user.manage")).toBe(true);
    expect(can(actor("admin"), "platform.configure")).toBe(false);
    expect(can(actor("super_admin"), "platform.configure")).toBe(true);
  });

  it("requires a verified email for state-changing actions only", () => {
    const unverified = actor("contributor", { emailVerified: false });
    expect(can(unverified, "submission.create")).toBe(false);
    expect(can(unverified, "dashboard.view")).toBe(true);
    expect(can(unverified, "submission.read_own", { ownerId: unverified.userId })).toBe(true);
  });

  it("denies banned users everything except public reads", () => {
    const banned = actor("editor", { banned: true });
    expect(can(banned, "catalogue.read")).toBe(true);
    expect(can(banned, "dashboard.view")).toBe(false);
    expect(can(banned, "dataset.edit")).toBe(false);
  });

  it("scopes owner actions to the owner", () => {
    const owner = actor("contributor");
    expect(can(owner, "submission.edit_own", { ownerId: owner.userId })).toBe(true);
    expect(can(owner, "submission.edit_own", { ownerId: "someone-else" })).toBe(false);
    expect(can(owner, "submission.edit_own")).toBe(false);
    expect(can(owner, "submission.read_own", { ownerId: "someone-else" })).toBe(false);
  });

  it("lets reviewers read any submission but never edit another user's", () => {
    const reviewer = actor("reviewer");
    expect(can(reviewer, "submission.read_own", { ownerId: "someone-else" })).toBe(true);
    expect(can(reviewer, "submission.edit_own", { ownerId: "someone-else" })).toBe(false);
    expect(can(actor("super_admin"), "submission.edit_own", { ownerId: "someone-else" })).toBe(false);
  });
});

describe("canAssignRole", () => {
  it("lets admins grant up to editor only", () => {
    const admin = actor("admin");
    expect(canAssignRole(admin, "reviewer")).toBe(true);
    expect(canAssignRole(admin, "editor")).toBe(true);
    expect(canAssignRole(admin, "admin")).toBe(false);
    expect(canAssignRole(admin, "super_admin")).toBe(false);
  });

  it("lets super admins grant any stored role", () => {
    expect(canAssignRole(actor("super_admin"), "admin")).toBe(true);
    expect(canAssignRole(actor("super_admin"), "super_admin")).toBe(true);
  });

  it("denies everyone else, and unverified or banned admins", () => {
    expect(canAssignRole(null, "contributor")).toBe(false);
    expect(canAssignRole(actor("editor"), "reviewer")).toBe(false);
    expect(canAssignRole(actor("admin", { emailVerified: false }), "reviewer")).toBe(false);
    expect(canAssignRole(actor("super_admin", { banned: true }), "admin")).toBe(false);
    expect(canAssignRole(actor("super_admin"), "visitor")).toBe(false);
  });
});
