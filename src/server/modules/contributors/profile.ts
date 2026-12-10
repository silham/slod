import "server-only";
import { z } from "zod";
import { can, type Actor } from "@/server/authz/policy";
import { db } from "@/server/db";
import { fieldErrors, publicUrl, type FieldErrors } from "@/server/modules/contributions/schemas";

const handle = z
  .string()
  .trim()
  .max(39, "tooLong")
  .regex(/^[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?$/, "invalid");

export const profileSchema = z.object({
  displayName: z.string().trim().min(2, "tooShort").max(100, "tooLong"),
  bio: z.string().trim().max(2_000, "tooLong").optional(),
  affiliationText: z.string().trim().max(200, "tooLong").optional(),
  website: publicUrl.optional(),
  githubUsername: handle.optional(),
  huggingfaceUsername: handle.optional(),
  isPublic: z.boolean(),
});

export async function getOwnProfile(actor: Actor) {
  if (!actor || !can(actor, "profile.edit_own", { ownerId: actor.userId })) return null;
  return db.contributorProfile.findUnique({
    where: { userId: actor.userId },
    select: {
      username: true,
      displayName: true,
      bio: true,
      affiliationText: true,
      affiliationVerifiedAt: true,
      website: true,
      githubUsername: true,
      huggingfaceUsername: true,
      isPublic: true,
    },
  });
}

/**
 * Update the actor's own profile. Changing the affiliation text clears its
 * verification: an administrator checked the old text, not the new one.
 */
export async function updateOwnProfile(actor: Actor, input: unknown): Promise<{ ok: true } | { ok: false; errors: FieldErrors }> {
  if (!actor || !can(actor, "profile.edit_own", { ownerId: actor.userId })) return { ok: false, errors: { _form: "forbidden" } };
  const parsed = profileSchema.safeParse(input);
  if (!parsed.success) return { ok: false, errors: fieldErrors(parsed.error) };
  const p = parsed.data;
  const current = await db.contributorProfile.findUnique({ where: { userId: actor.userId }, select: { affiliationText: true } });
  if (!current) return { ok: false, errors: { _form: "notFound" } };
  const affiliation = p.affiliationText ?? null;
  await db.contributorProfile.update({
    where: { userId: actor.userId },
    data: {
      displayName: p.displayName,
      bio: p.bio ?? null,
      website: p.website ?? null,
      githubUsername: p.githubUsername ?? null,
      huggingfaceUsername: p.huggingfaceUsername ?? null,
      isPublic: p.isPublic,
      affiliationText: affiliation,
      ...(affiliation !== current.affiliationText ? { affiliationVerifiedAt: null } : {}),
    },
  });
  return { ok: true };
}
