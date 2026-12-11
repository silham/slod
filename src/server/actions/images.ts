"use server";

import { refresh, updateTag } from "next/cache";
import { getActor } from "@/server/auth/session";
import { CATALOGUE_TAG } from "@/server/modules/catalogue/queries";
import type { Result } from "@/server/modules/contributions/service";
import { setCategoryImage, setDatasetImage, setSubmissionImage } from "@/server/modules/images/service";

const SETTERS = { submission: setSubmissionImage, dataset: setDatasetImage, category: setCategoryImage } as const;

export type ImageTarget = keyof typeof SETTERS;

/** Upload (`image` field) or, without one, remove. Permission is checked in the service. */
export async function setImageAction(target: ImageTarget, id: string, form: FormData): Promise<Result> {
  if (!Object.hasOwn(SETTERS, target)) return { ok: false, errors: { _form: "notFound" } };
  const file = form.get("image");
  const input = file instanceof Blob && file.size > 0 ? file : null;
  if (!input && form.get("remove") !== "true") return { ok: false, errors: { _form: "image_invalid" } };
  const result = await SETTERS[target](await getActor(), String(id), input);
  if (result.ok && target !== "submission") updateTag(CATALOGUE_TAG);
  refresh();
  return result;
}
