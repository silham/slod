import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Actor } from "@/server/authz/policy";
import { db } from "@/server/db";
import { defaultImageSrc } from "@/lib/images";
import { getObject, isStorageConfigured } from "@/server/lib/storage";
import { getRecentDatasets } from "@/server/modules/catalogue/queries";
import {
  createSubmission,
  createUpdateSubmission,
  deleteDraft,
  saveDatasetDraft,
  submitSubmission,
} from "@/server/modules/contributions/service";
import { readImage, setCategoryImage, setDatasetImage, setSubmissionImage } from "@/server/modules/images/service";
import { REVIEW_CHECKLIST } from "@/server/modules/review/checklist";
import { decide } from "@/server/modules/review/decide";

/**
 * Featured images against real object storage (compose `s3` service): who may
 * set one, who may fetch it, what is stored, and that nothing unused is left.
 */

const TAG = `it-images-${Date.now()}`;
type User = NonNullable<Actor>;
let owner: User, other: User, reviewer: User, editor: User, admin: User;
let categoryId: string;
let previousCategoryImage: string | null;
let sourceId: string;

async function makeUser(key: string, role: User["role"]): Promise<User> {
  const user = await db.user.create({
    data: {
      name: `${TAG} ${key}`,
      email: `${TAG}-${key}@example.test`,
      emailVerified: true,
      role,
      profile: { create: { username: `${TAG}-${key}`, displayName: `${TAG} ${key}` } },
    },
  });
  return { userId: user.id, role, emailVerified: true, banned: false };
}

const png = async (color: string) =>
  new Blob([
    new Uint8Array(
      await sharp({ create: { width: 640, height: 480, channels: 3, background: color } })
        .png()
        .toBuffer(),
    ),
  ]);
const keyOfSubmission = async (id: string) => (await db.submission.findUniqueOrThrow({ where: { id } })).imageKey;
const keyOfDataset = async (id: string) => (await db.dataset.findUniqueOrThrow({ where: { id } })).imageKey;
const read = (key: string, viewer: Actor) => readImage(key.replace("images/", ""), async () => viewer);

// Skipped locally without an S3 gateway; in CI a skip would hide a broken setup.
if (process.env.CI && !isStorageConfigured()) {
  throw new Error("Image tests need S3_* settings in CI (start the gateway and run pnpm storage:init).");
}

beforeAll(async () => {
  if (!isStorageConfigured()) return;
  [owner, other, reviewer, editor, admin] = await Promise.all([
    makeUser("owner", "contributor"),
    makeUser("other", "contributor"),
    makeUser("reviewer", "reviewer"),
    makeUser("editor", "editor"),
    makeUser("admin", "admin"),
  ]);
  const category = await db.category.findFirstOrThrow({ where: { parentId: null, isActive: true } });
  categoryId = category.id;
  previousCategoryImage = category.imageKey;
  sourceId = (await db.source.findFirstOrThrow({ where: { isPublic: true } })).id;
});

afterAll(async () => {
  if (!isStorageConfigured()) return;
  const userIds = [owner, other, reviewer, editor, admin].filter(Boolean).map((u) => u.userId);
  await db.category.update({ where: { id: categoryId }, data: { imageKey: previousCategoryImage } });
  const datasets = await db.dataset.findMany({ where: { contributor: { userId: { in: userIds } } }, select: { id: true } });
  const ids = datasets.map((d) => d.id);
  await db.submission.deleteMany({ where: { submitterId: { in: userIds } } });
  await db.datasetSource.deleteMany({ where: { datasetId: { in: ids } } });
  await db.dataset.deleteMany({ where: { id: { in: ids } } });
  await db.auditLog.deleteMany({ where: { actorId: { in: userIds } } });
  await db.user.deleteMany({ where: { id: { in: userIds } } });
});

async function draft(who: User): Promise<string> {
  const { id } = (await createSubmission(who, "EXTERNAL_REPOSITORY")) as { id: string };
  await saveDatasetDraft(who, id, {
    title: `${TAG} Reservoir levels`,
    summary: "Daily reservoir levels for the major tanks of Sri Lanka.",
    description: "Daily water levels of the major irrigation reservoirs, compiled from published bulletins.",
    categoryId,
    licenseId: "CC-BY-4.0",
    sources: [{ sourceId }],
  });
  return id;
}

async function submit(who: User, id: string) {
  await db.submission.update({ where: { id }, data: { repositoryUrl: `https://zenodo.org/records/${Date.now()}` } });
  expect(await submitSubmission(who, id)).toEqual({ ok: true });
}

const approve = (id: string, level?: "COMMUNITY_SUBMITTED") =>
  decide(editor, id, {
    decision: "APPROVE",
    checklist: Object.fromEntries(REVIEW_CHECKLIST.map((k) => [k, { passed: true }])),
    publicNote: "Checked.",
    verificationLevel: level,
    sources: [],
  });

describe.skipIf(!isStorageConfigured())("submission images", () => {
  it("stores only WebP, for the owner of an editable dataset submission", async () => {
    const id = await draft(owner);
    expect(await setSubmissionImage(other, id, await png("#111111"))).toMatchObject({ ok: false });
    expect(await setSubmissionImage(null, id, await png("#111111"))).toMatchObject({ ok: false });
    expect(await setSubmissionImage(owner, id, new Blob(["not an image"]))).toMatchObject({ errors: { _form: "image_invalid" } });
    expect(await setSubmissionImage(owner, id, new Blob([new Uint8Array(4 * 1024 * 1024 + 1)]))).toMatchObject({
      errors: { _form: "image_too_large" },
    });
    expect(await keyOfSubmission(id)).toBeNull();

    expect(await setSubmissionImage(owner, id, await png("#222222"))).toEqual({ ok: true });
    const first = (await keyOfSubmission(id))!;
    expect(first).toMatch(/^images\/[0-9a-f-]{36}\.webp$/);
    expect((await sharp(Buffer.from((await getObject(first))!)).metadata()).format).toBe("webp");

    // Replacing and then deleting the draft leaves nothing behind.
    expect(await setSubmissionImage(owner, id, await png("#333333"))).toEqual({ ok: true });
    const second = (await keyOfSubmission(id))!;
    expect(await getObject(first)).toBeNull();
    expect(await deleteDraft(owner, id)).toEqual({ ok: true });
    expect(await getObject(second)).toBeNull();
  });

  it("keeps a draft's image to its owner, and a submitted one to owner and reviewers", async () => {
    const id = await draft(owner);
    await setSubmissionImage(owner, id, await png("#444444"));
    const key = (await keyOfSubmission(id))!;
    expect(await read(key, owner)).toMatchObject({ isPublic: false });
    for (const viewer of [null, other, reviewer]) expect(await read(key, viewer)).toBeNull();

    await submit(owner, id);
    expect(await read(key, reviewer)).toMatchObject({ isPublic: false });
    expect(await read(key, other)).toBeNull();
    expect(await read(key, null)).toBeNull();
  });

  it("moves to the dataset on approval, survives an update without one and is replaced by one with", async () => {
    const id = await draft(owner);
    await setSubmissionImage(owner, id, await png("#555555"));
    const key = (await keyOfSubmission(id))!;
    await submit(owner, id);
    expect(await approve(id, "COMMUNITY_SUBMITTED")).toMatchObject({ ok: true });
    const datasetId = (await db.submission.findUniqueOrThrow({ where: { id } })).datasetId!;
    expect(await keyOfSubmission(id)).toBeNull();
    expect(await keyOfDataset(datasetId)).toBe(key);
    expect(await read(key, null)).toMatchObject({ isPublic: true });

    const plain = (await createUpdateSubmission(owner, datasetId)) as { id: string };
    await submit(owner, plain.id);
    expect(await approve(plain.id)).toMatchObject({ ok: true });
    expect(await keyOfDataset(datasetId)).toBe(key);

    const withImage = (await createUpdateSubmission(owner, datasetId)) as { id: string };
    await setSubmissionImage(owner, withImage.id, await png("#666666"));
    const next = (await keyOfSubmission(withImage.id))!;
    await submit(owner, withImage.id);
    expect(await approve(withImage.id)).toMatchObject({ ok: true });
    expect(await keyOfDataset(datasetId)).toBe(next);
    expect(await getObject(key)).toBeNull();

    // Archived datasets stop serving their image to the public.
    await db.dataset.update({ where: { id: datasetId }, data: { publicationStatus: "ARCHIVED" } });
    expect(await read(next, null)).toBeNull();
    expect(await read(next, editor)).toMatchObject({ isPublic: false });
  });
});

describe.skipIf(!isStorageConfigured())("dataset and category images", () => {
  it("lets editors set dataset images and admins category images, with the card falling back in order", async () => {
    const id = await draft(owner);
    await submit(owner, id);
    await approve(id, "COMMUNITY_SUBMITTED");
    const datasetId = (await db.submission.findUniqueOrThrow({ where: { id } })).datasetId!;
    const card = async () => (await getRecentDatasets("published", 50)).find((d) => d.id === datasetId)!.image;
    await db.category.update({ where: { id: categoryId }, data: { imageKey: null } });
    expect(await card()).toBe(defaultImageSrc(datasetId));

    expect(await setCategoryImage(editor, categoryId, await png("#777777"))).toMatchObject({ ok: false });
    expect(await setCategoryImage(admin, categoryId, await png("#777777"))).toEqual({ ok: true });
    const categoryKey = (await db.category.findUniqueOrThrow({ where: { id: categoryId } })).imageKey!;
    expect(await card()).toBe(`/api/images/${categoryKey.slice("images/".length)}`);
    expect(await read(categoryKey, null)).toMatchObject({ isPublic: true });

    expect(await setDatasetImage(owner, datasetId, await png("#888888"))).toMatchObject({ ok: false });
    expect(await setDatasetImage(editor, datasetId, await png("#888888"))).toEqual({ ok: true });
    const datasetKey = (await keyOfDataset(datasetId))!;
    expect(await card()).toBe(`/api/images/${datasetKey.slice("images/".length)}`);

    expect(await setDatasetImage(editor, datasetId, null)).toEqual({ ok: true });
    expect(await setCategoryImage(admin, categoryId, null)).toEqual({ ok: true });
    expect(await card()).toBe(defaultImageSrc(datasetId));
    expect(await getObject(datasetKey)).toBeNull();
    expect(await getObject(categoryKey)).toBeNull();
    expect(await db.auditLog.count({ where: { entityId: datasetId, action: { startsWith: "dataset.image" } } })).toBe(2);
  });

  it("rejects names that are not stored images", async () => {
    for (const name of ["../secret", "quarantine.webp", "x.webp", `${crypto.randomUUID()}.webp`]) {
      expect(await readImage(name, async () => admin)).toBeNull();
    }
  });
});
