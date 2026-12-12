"use server";

import { refresh } from "next/cache";
import { getActor } from "@/server/auth/session";
import { createApiToken, revokeApiToken } from "@/server/modules/api-tokens/service";
import type { FieldErrors } from "@/server/modules/contributions/schemas";

/**
 * Server actions for personal access tokens. Both re-read the session and go
 * through the token service, which checks permission and ownership itself.
 */

/** `token` is the one and only time the secret leaves the server: it lives in this action's result and nowhere else. */
export type TokenFormState = { ok: boolean; errors: FieldErrors; created?: { id: string; name: string; token: string } };

function field(form: FormData, key: string): string {
  const v = form.get(key);
  return typeof v === "string" ? v : "";
}

export async function createApiTokenAction(_prev: TokenFormState, form: FormData): Promise<TokenFormState> {
  const name = field(form, "name");
  const result = await createApiToken(await getActor(), { name, expiresIn: field(form, "expiresIn") || undefined });
  if (!result.ok) return { ok: false, errors: result.errors };
  refresh();
  return { ok: true, errors: {}, created: { id: result.id, name: name.trim(), token: result.token } };
}

export async function revokeApiTokenAction(form: FormData): Promise<void> {
  // A token that is already gone (revoked in another tab) is not an error worth showing: the list refreshes either way.
  await revokeApiToken(await getActor(), field(form, "id"));
  refresh();
}
