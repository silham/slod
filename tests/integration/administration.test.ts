import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Actor } from "@/server/authz/policy";
import { db } from "@/server/db";
import { getPublishedDataset } from "@/server/modules/catalogue/queries";
import { listAuditLog } from "@/server/modules/administration/audit-log";
import { setDatasetArchived, setDatasetFeatured, setVerificationLevel } from "@/server/modules/administration/datasets";
import { listIssues, reportIssue, setIssueStatus } from "@/server/modules/administration/issues";
import { updatePublicationState, updateSourceState } from "@/server/modules/administration/sources";
import { getAdminUser, setAffiliationVerified, setUserRole, setUserSuspended } from "@/server/modules/administration/users";

/**
 * Administration services: role gates, the user-management rules, and that
 * every change writes its audit row. Uses its own users, dataset, source and
 * publication; removes them afterwards.
 */

const TAG = `it-admin-${Date.now()}`;
type Role = NonNullable<Actor>["role"];

let contributor: NonNullable<Actor>;
let reviewer: NonNullable<Actor>;
let editor: NonNullable<Actor>;
let admin: NonNullable<Actor>;
let admin2: NonNullable<Actor>;
let superAdmin: NonNullable<Actor>;
let datasetId: string;
let datasetSlug: string;
let sourceId: string;
let publicationId: string;

async function makeUser(key: string, role: Role): Promise<NonNullable<Actor>> {
  const user = await db.user.create({
    data: {
      name: `${TAG} ${key}`,
      email: `${TAG}-${key}@example.test`,
      emailVerified: true,
      role,
      profile: { create: { username: `${TAG}-${key}`, displayName: `${TAG} ${key}`, affiliationText: "University of Example" } },
    },
  });
  return { userId: user.id, role, emailVerified: true, banned: false };
}

const audits = async (entityId: string) =>
  (await db.auditLog.findMany({ where: { entityId }, select: { action: true } })).map((a) => a.action);

beforeAll(async () => {
  [contributor, reviewer, editor, admin, admin2, superAdmin] = await Promise.all([
    makeUser("contributor", "contributor"),
    makeUser("reviewer", "reviewer"),
    makeUser("editor", "editor"),
    makeUser("admin", "admin"),
    makeUser("admin2", "admin"),
    makeUser("super", "super_admin"),
  ]);
  const category = await db.category.findFirstOrThrow({ where: { parentId: null, isActive: true }, select: { id: true } });
  const profile = await db.contributorProfile.findUniqueOrThrow({ where: { userId: contributor.userId }, select: { id: true } });
  const source = await db.source.create({
    data: {
      slug: `${TAG}-source`,
      name: `${TAG} Source`,
      institutionType: "GOVERNMENT_DEPARTMENT",
      isPublic: true,
      discoveryStatus: "APPROVED",
    },
  });
  sourceId = source.id;
  const publication = await db.publication.create({
    data: { sourceId, title: `${TAG} Report`, url: "https://example.gov.lk/r.pdf", publicationType: "ANNUAL_REPORT", isPublic: true },
  });
  publicationId = publication.id;
  const dataset = await db.dataset.create({
    data: {
      slug: `${TAG}-dataset`,
      title: `${TAG} Dataset`,
      summary: "A dataset for administration tests.",
      description: "A dataset for administration tests, removed afterwards.",
      categoryId: category.id,
      contributorId: profile.id,
      licenseId: "CC-BY-4.0",
      sources: { create: { sourceId, publicationId } },
    },
  });
  datasetId = dataset.id;
  datasetSlug = dataset.slug;
});

afterAll(async () => {
  const ids = [contributor, reviewer, editor, admin, admin2, superAdmin].filter(Boolean).map((u) => u.userId);
  await db.auditLog.deleteMany({
    where: { OR: [{ actorId: { in: ids } }, { entityId: { in: [datasetId, sourceId, publicationId, ...ids] } }] },
  });
  await db.dataset.deleteMany({ where: { id: datasetId } });
  await db.publication.deleteMany({ where: { sourceId } });
  await db.source.deleteMany({ where: { id: sourceId } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
  await db.$disconnect();
});

describe("datasets", () => {
  it("only editors archive; archiving hides the dataset and unfeatures it; restore brings it back", async () => {
    expect(await setDatasetArchived(reviewer, datasetId, true, "Duplicate")).toEqual({ ok: false, errors: { _form: "notFound" } });
    expect(await setDatasetArchived(editor, datasetId, true, "")).toMatchObject({ ok: false, errors: { reason: "tooShort" } });

    expect(await setDatasetFeatured(editor, datasetId, true)).toEqual({ ok: true });
    expect(await setDatasetArchived(editor, datasetId, true, "Duplicate of another record")).toEqual({ ok: true, slug: datasetSlug });
    expect(await getPublishedDataset(datasetSlug)).toBeNull();
    expect(await db.featuredDataset.count({ where: { datasetId } })).toBe(0);
    expect(await setDatasetFeatured(editor, datasetId, true)).toEqual({ ok: false, errors: { _form: "notPublished" } });
    expect(await setDatasetArchived(editor, datasetId, true, "again")).toEqual({ ok: false, errors: { _form: "conflict" } });

    expect(await setDatasetArchived(editor, datasetId, false, "Restored after checking")).toEqual({ ok: true, slug: datasetSlug });
    expect(await getPublishedDataset(datasetSlug)).not.toBeNull();
    expect(await audits(datasetId)).toEqual(expect.arrayContaining(["dataset.feature", "dataset.archive", "dataset.restore"]));
  });

  it("verification level changes are recorded; data validated needs a completed validation run", async () => {
    expect(await setVerificationLevel(reviewer, datasetId, { level: "METADATA_REVIEWED", rationale: "Checked." })).toMatchObject({
      ok: false,
    });
    expect(await setVerificationLevel(editor, datasetId, { level: "DATA_VALIDATED", rationale: "Looks right" })).toEqual({
      ok: false,
      errors: { level: "needsValidationRun" },
    });
    expect(
      await setVerificationLevel(editor, datasetId, { level: "METADATA_REVIEWED", rationale: "Metadata checked against the report" }),
    ).toEqual({
      ok: true,
    });
    const records = await db.verificationRecord.findMany({ where: { datasetId } });
    expect(records).toEqual([expect.objectContaining({ level: "METADATA_REVIEWED", previousLevel: "COMMUNITY_SUBMITTED" })]);
    expect(await audits(datasetId)).toContain("dataset.verification");
  });
});

describe("sources", () => {
  it("a source or publication cited by a published dataset cannot be hidden", async () => {
    expect(await updateSourceState(reviewer, sourceId, { isPublic: false })).toEqual({ ok: false, errors: { _form: "notFound" } });
    expect(await updateSourceState(editor, sourceId, { isPublic: false })).toEqual({ ok: false, errors: { _form: "sourceInUse" } });
    expect(await updatePublicationState(editor, publicationId, { isPublic: false })).toEqual({
      ok: false,
      errors: { _form: "publicationInUse" },
    });
    expect(await updateSourceState(editor, sourceId, { discoveryStatus: "EXTRACTION_PLANNED" })).toEqual({ ok: true });
    expect(await updateSourceState(editor, sourceId, { discoveryStatus: "NOPE" })).toEqual({
      ok: false,
      errors: { discoveryStatus: "invalid" },
    });
    expect(await audits(sourceId)).toEqual(["source.update"]);
  });
});

describe("users", () => {
  it("only admins manage users, never themselves or peers; grants stay within their rank", async () => {
    expect(await getAdminUser(editor, contributor.userId)).toBeNull();
    expect(await setUserRole(editor, contributor.userId, "reviewer")).toEqual({ ok: false, errors: { _form: "notFound" } });
    expect(await setUserRole(admin, admin.userId, "contributor")).toEqual({ ok: false, errors: { _form: "notYourself" } });
    expect(await setUserRole(admin, admin2.userId, "contributor")).toEqual({ ok: false, errors: { _form: "forbidden" } });
    expect(await setUserRole(admin, contributor.userId, "admin")).toEqual({ ok: false, errors: { role: "forbidden" } });
    expect(await setUserRole(admin, contributor.userId, "visitor")).toEqual({ ok: false, errors: { role: "invalid" } });

    expect(await setUserRole(admin, contributor.userId, "reviewer")).toEqual({ ok: true });
    expect((await db.user.findUniqueOrThrow({ where: { id: contributor.userId } })).role).toBe("reviewer");
    expect(await setUserRole(admin, contributor.userId, "contributor")).toEqual({ ok: true });
    expect(await audits(contributor.userId)).toEqual(["user.role_change", "user.role_change"]);

    const view = await getAdminUser(admin, contributor.userId);
    expect(view?.manageable).toBe(true);
    expect(view?.assignable).toEqual(["contributor", "reviewer", "editor"]);
    expect((await getAdminUser(admin, admin2.userId))?.manageable).toBe(false);
  });

  it("the last super admin cannot be demoted or suspended", async () => {
    // Other super admins may exist in the database; count them out for this check.
    const others = await db.user.findMany({
      where: { role: "super_admin", id: { not: superAdmin.userId } },
      select: { id: true, banned: true },
    });
    await db.user.updateMany({ where: { id: { in: others.map((o) => o.id) } }, data: { banned: true } });
    try {
      const actor = { ...admin, role: "super_admin" as const }; // a super admin acting on another
      expect(await setUserRole(actor, superAdmin.userId, "admin")).toEqual({ ok: false, errors: { _form: "lastSuperAdmin" } });
      expect(await setUserSuspended(actor, superAdmin.userId, true, "Testing the rule")).toEqual({
        ok: false,
        errors: { _form: "lastSuperAdmin" },
      });
    } finally {
      for (const o of others) await db.user.update({ where: { id: o.id }, data: { banned: o.banned } });
    }
  });

  it("suspension bans the account and ends its sessions; affiliation can be verified", async () => {
    await db.session.create({ data: { userId: contributor.userId, token: `${TAG}-token`, expiresAt: new Date(Date.now() + 86_400_000) } });
    expect(await setUserSuspended(admin, contributor.userId, true, "")).toMatchObject({ ok: false, errors: { reason: "tooShort" } });
    expect(await setUserSuspended(admin, contributor.userId, true, "Spam submissions")).toEqual({ ok: true });
    expect(await db.session.count({ where: { userId: contributor.userId } })).toBe(0);
    expect((await db.user.findUniqueOrThrow({ where: { id: contributor.userId } })).banned).toBe(true);
    expect(await setUserSuspended(admin, contributor.userId, false, undefined)).toEqual({ ok: true });

    expect(await setAffiliationVerified(admin, contributor.userId, true)).toEqual({ ok: true });
    const profile = await db.contributorProfile.findUniqueOrThrow({ where: { userId: contributor.userId } });
    expect(profile.affiliationVerifiedAt).not.toBeNull();
    expect(await audits(contributor.userId)).toEqual(expect.arrayContaining(["user.suspend", "user.unsuspend", "user.affiliation_verify"]));
  });
});

describe("issues and audit", () => {
  it("signed-in users report problems on published datasets; reviewers triage them", async () => {
    expect(await reportIssue(null, datasetId, { type: "BROKEN_LINK", description: "The download link returns 404." })).toEqual({
      ok: false,
      errors: { _form: "signInToReport" },
    });
    expect(await reportIssue(contributor, datasetId, { type: "BROKEN_LINK", description: "short" })).toMatchObject({
      ok: false,
      errors: { description: "tooShort" },
    });
    expect(await reportIssue(contributor, datasetId, { type: "BROKEN_LINK", description: "The download link returns 404." })).toEqual({
      ok: true,
    });

    expect(await listIssues(contributor)).toEqual([]);
    const open = (await listIssues(reviewer)).filter((i) => i.dataset.id === datasetId);
    expect(open).toHaveLength(1);
    expect(await setIssueStatus(reviewer, open[0]!.id, { status: "RESOLVED", note: "Link fixed upstream." })).toEqual({ ok: true });
    expect((await listIssues(reviewer)).filter((i) => i.dataset.id === datasetId)).toEqual([]);
    expect(await audits(open[0]!.id)).toEqual(["issue.status"]);
    await db.auditLog.deleteMany({ where: { entityId: open[0]!.id } });
  });

  it("only admins read the audit log", async () => {
    expect((await listAuditLog(editor, { entityId: datasetId })).items).toEqual([]);
    const log = await listAuditLog(admin, { entityId: datasetId });
    expect(log.items.map((i) => i.action)).toEqual(expect.arrayContaining(["dataset.archive", "dataset.verification"]));
  });
});
