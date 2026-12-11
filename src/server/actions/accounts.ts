"use server";

import { refresh, updateTag } from "next/cache";
import { headers } from "next/headers";
import { getActor } from "@/server/auth/session";
import { CATALOGUE_TAG } from "@/server/modules/catalogue/queries";
import { disconnectGithub } from "@/server/modules/contributors/github";

export async function disconnectGithubAction(): Promise<{ ok: boolean }> {
  const result = await disconnectGithub(await getActor(), await headers());
  // Public contributor pages show the connected username and are cached.
  if (result.ok) updateTag(CATALOGUE_TAG);
  refresh();
  return result;
}
