"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useFormatter, useTranslations } from "next-intl";
import { codeText } from "@/i18n/codes";
import { buttonVariants } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { StalledNotice } from "./stalled-notice";
import { usePoll } from "./use-poll";
import { completeUploadAction, removeFileAction, requestUploadAction } from "@/server/actions/contributions";

const ACCEPT = ".csv,.tsv,.json,.geojson,.xlsx,.parquet,.zip";

export type FileView = {
  id: string;
  name: string;
  size: number;
  status: "PENDING_UPLOAD" | "QUARANTINED" | "VALIDATING" | "ACCEPTED" | "REJECTED";
  reason: string | null;
  report: unknown;
};

function reportSummary(report: unknown): { rows: number | null; columns: number | null } {
  if (!report || typeof report !== "object") return { rows: null, columns: null };
  const r = report as Record<string, unknown>;
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
  return { rows: num(r.rowCount), columns: Array.isArray(r.columns) ? r.columns.length : null };
}

export function FilesPanel({ id, files, maxBytes }: { id: string; files: FileView[]; maxBytes: number }) {
  const t = useTranslations("Submit.files");
  const errorsT = useTranslations("Submit.errors");
  const enums = useTranslations("Enums.FileStatus");
  const format = useFormatter();
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [removing, startRemove] = useTransition();

  const inProgress = files.some((f) => f.status === "QUARANTINED" || f.status === "VALIDATING");
  const poll = usePoll(inProgress);

  const message = (code: string | null | undefined) => codeText(errorsT, code, "generic");
  const size = (bytes: number) => format.number(bytes / (1024 * 1024), { maximumFractionDigits: 1 }) + " MB";

  async function upload(file: File) {
    setError(null);
    setUploading(file.name);
    try {
      const requested = await requestUploadAction(id, file.name, file.size);
      if (!requested.ok) {
        setError(message(requested.errors._form));
        return;
      }
      const put = await fetch(requested.url, { method: "PUT", headers: requested.headers, body: file });
      if (!put.ok) {
        setError(t("uploadFailed"));
        return;
      }
      const completed = await completeUploadAction(id, requested.fileId);
      if (!completed.ok) setError(message(completed.errors._form));
    } catch {
      setError(t("uploadFailed"));
    } finally {
      setUploading(null);
      if (inputRef.current) inputRef.current.value = "";
      router.refresh();
    }
  }

  return (
    <section aria-labelledby="files-heading" className="space-y-4 rounded-md border bg-card p-5">
      <div>
        <h2 id="files-heading" className="text-base font-semibold">
          {t("label")}
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">{t("hint", { max: size(maxBytes) })}</p>
      </div>

      {poll.stalled ? <StalledNotice onRetry={poll.retry} /> : null}

      {files.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("none")}</p>
      ) : (
        <ul className="divide-y rounded-md border">
          {files.map((f) => {
            const summary = reportSummary(f.report);
            return (
              <li key={f.id} className="flex flex-wrap items-center justify-between gap-3 p-3 text-sm">
                <div className="min-w-0">
                  <p className="truncate font-medium">{f.name}</p>
                  <p className="text-xs text-muted-foreground">
                    {size(f.size)}
                    {summary.rows != null ? ` · ${t("rows", { count: summary.rows })}` : ""}
                    {summary.columns != null ? ` · ${t("columns", { count: summary.columns })}` : ""}
                  </p>
                  {f.status === "REJECTED" ? <p className="mt-1 text-xs text-destructive">{message(f.reason)}</p> : null}
                </div>
                <div className="flex items-center gap-2">
                  <Badge variant={f.status === "ACCEPTED" ? "primary" : f.status === "REJECTED" ? "warning" : "muted"}>
                    {enums(f.status)}
                  </Badge>
                  <button
                    type="button"
                    disabled={removing}
                    onClick={() => startRemove(async () => void (await removeFileAction(id, f.id)))}
                    className={buttonVariants({ variant: "ghost", size: "sm" })}
                    aria-label={`${t("remove")}: ${f.name}`}
                  >
                    {t("remove")}
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <div aria-live="polite" className="space-y-2">
        {uploading ? <p className="text-sm text-muted-foreground">{t("uploading", { name: uploading })}</p> : null}
        {error ? (
          <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
            {error}
          </p>
        ) : null}
      </div>

      <div>
        <button
          type="button"
          disabled={uploading !== null}
          onClick={() => inputRef.current?.click()}
          className={buttonVariants({ variant: "outline", size: "lg" })}
        >
          {t("choose")}
        </button>
        <input
          ref={inputRef}
          id="file-upload"
          type="file"
          accept={ACCEPT}
          className="sr-only"
          tabIndex={-1}
          aria-label={t("choose")}
          disabled={uploading !== null}
          onChange={(e) => {
            const file = e.currentTarget.files?.[0];
            if (file) void upload(file);
          }}
        />
        <noscript>
          <p className="mt-2 text-sm text-muted-foreground">{t("jsRequired")}</p>
        </noscript>
      </div>
    </section>
  );
}
