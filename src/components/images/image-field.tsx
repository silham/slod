"use client";

import Image from "next/image";
import { useId, useRef, useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { codeText } from "@/i18n/codes";
import { buttonVariants } from "@/components/ui/button";
import { IMAGE_ACCEPT, IMAGE_HEIGHT, IMAGE_MAX_BYTES, IMAGE_WIDTH } from "@/lib/images";
import { setImageAction, type ImageTarget } from "@/server/actions/images";

/**
 * Preview, upload and remove one featured image. `src` is what dataset cards
 * show now; `isOwn` says whether it is this record's own image (removable).
 */
export function ImageField({
  target,
  id,
  src,
  isOwn,
  note,
  name,
}: {
  target: ImageTarget;
  id: string;
  src: string | null;
  isOwn: boolean;
  note: string;
  /** Distinguishes the buttons when several fields share a page. */
  name?: string;
}) {
  const t = useTranslations("Images");
  const errorsT = useTranslations("Submit.errors");
  const inputRef = useRef<HTMLInputElement>(null);
  const hintId = useId();
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const label = (action: string) => (name ? `${action}: ${name}` : undefined);

  function send(form: FormData) {
    setError(null);
    startTransition(async () => {
      try {
        const result = await setImageAction(target, id, form);
        if (!result.ok) setError(codeText(errorsT, result.errors._form, "generic"));
      } catch {
        setError(codeText(errorsT, "generic", "generic"));
      }
    });
  }

  function upload(file: File) {
    if (file.size > IMAGE_MAX_BYTES) {
      setError(codeText(errorsT, "image_too_large", "generic"));
      return;
    }
    const form = new FormData();
    form.set("image", file);
    send(form);
  }

  return (
    <div className="flex flex-wrap items-start gap-4">
      {src ? (
        <Image
          src={src}
          alt=""
          width={IMAGE_WIDTH}
          height={IMAGE_HEIGHT}
          unoptimized
          className="aspect-video w-56 rounded-md border bg-muted object-cover"
        />
      ) : (
        <p className="flex aspect-video w-56 items-center justify-center rounded-md border bg-muted text-xs text-muted-foreground">
          {t("none")}
        </p>
      )}
      <div className="min-w-0 flex-1 basis-56 space-y-2">
        <p className="text-sm text-muted-foreground">{note}</p>
        <p id={hintId} className="text-xs text-muted-foreground">
          {t("hint", { max: IMAGE_MAX_BYTES / (1024 * 1024) })}
        </p>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={pending}
            onClick={() => inputRef.current?.click()}
            className={buttonVariants({ variant: "outline" })}
            aria-label={label(isOwn ? t("replace") : t("choose"))}
            aria-describedby={hintId}
          >
            {pending ? t("saving") : isOwn ? t("replace") : t("choose")}
          </button>
          {isOwn ? (
            <button
              type="button"
              disabled={pending}
              onClick={() => {
                const form = new FormData();
                form.set("remove", "true");
                send(form);
              }}
              className={buttonVariants({ variant: "ghost" })}
              aria-label={label(t("remove"))}
            >
              {t("remove")}
            </button>
          ) : null}
        </div>
        <input
          ref={inputRef}
          type="file"
          accept={IMAGE_ACCEPT}
          className="sr-only"
          tabIndex={-1}
          aria-label={name ? `${t("file")}: ${name}` : t("file")}
          disabled={pending}
          onChange={(e) => {
            const file = e.currentTarget.files?.[0];
            if (file) upload(file);
            e.currentTarget.value = "";
          }}
        />
        <div aria-live="polite">
          {error ? (
            <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
              {error}
            </p>
          ) : null}
        </div>
        <noscript>
          <p className="text-sm text-muted-foreground">{t("jsRequired")}</p>
        </noscript>
      </div>
    </div>
  );
}
