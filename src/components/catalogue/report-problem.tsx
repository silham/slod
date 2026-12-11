"use client";

import { useActionState } from "react";
import { useTranslations } from "next-intl";
import { Link, usePathname } from "@/i18n/navigation";
import { codeText } from "@/i18n/codes";
import { authClient } from "@/lib/auth-client";
import { buttonVariants } from "@/components/ui/button";
import { reportIssueAction, type ReportState } from "@/server/actions/issues";
import { ISSUE_TYPES } from "@/server/modules/administration/issue-types";

const fieldClass =
  "mt-1 w-full rounded-md border border-input bg-background px-3 text-sm focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none";

/**
 * Report form for the (cached) dataset page. Rendered on the client so the
 * page itself stays static; the server action re-checks everything.
 */
export function ReportProblem({ datasetId }: { datasetId: string }) {
  const t = useTranslations("Dataset.report");
  const enums = useTranslations("Enums.IssueType");
  const errors = useTranslations("Submit.errors");
  const pathname = usePathname();
  const { data: session, isPending } = authClient.useSession();
  const [state, action, pending] = useActionState<ReportState, FormData>(reportIssueAction, { status: "idle" });

  if (isPending) return <div className="mt-2 h-10" aria-hidden="true" />;
  if (!session) {
    return (
      <Link
        href={{ pathname: "/sign-in", query: { next: pathname } }}
        className="mt-2 block text-sm font-medium text-primary hover:underline"
      >
        {t("signIn")}
      </Link>
    );
  }
  if (state.status === "sent") {
    return (
      <p role="status" className="mt-2 rounded-lg bg-muted p-3 text-sm">
        {t("sent")}
      </p>
    );
  }
  const err = (key: string) => state.errors?.[key];
  const general = state.errors ? (Object.entries(state.errors).find(([k]) => k !== "type" && k !== "description")?.[1] ?? null) : null;

  return (
    <form action={action} className="mt-2 space-y-3 rounded-lg border p-3 text-sm">
      <p className="text-muted-foreground">{t("intro")}</p>
      <input type="hidden" name="datasetId" value={datasetId} />
      <label className="block">
        <span className="font-medium">{t("type")}</span>
        <select name="type" required className={`${fieldClass} h-9`} aria-invalid={Boolean(err("type"))} defaultValue="">
          <option value="" disabled />
          {ISSUE_TYPES.map((type) => (
            <option key={type} value={type}>
              {enums(type)}
            </option>
          ))}
        </select>
        {err("type") ? <span className="mt-1 block text-xs text-destructive">{codeText(errors, err("type"), "generic")}</span> : null}
      </label>
      <label className="block">
        <span className="font-medium">{t("description")}</span>
        <textarea
          name="description"
          required
          minLength={10}
          maxLength={5000}
          rows={4}
          className={`${fieldClass} py-2`}
          aria-describedby="report-hint"
          aria-invalid={Boolean(err("description"))}
        />
        <span id="report-hint" className="mt-1 block text-xs text-muted-foreground">
          {t("descriptionHint")}
        </span>
        {err("description") ? (
          <span className="mt-1 block text-xs text-destructive">{codeText(errors, err("description"), "generic")}</span>
        ) : null}
      </label>
      {general ? (
        <p role="alert" className="text-xs text-destructive">
          {codeText(errors, general, "generic")}
        </p>
      ) : null}
      <button type="submit" disabled={pending} className={buttonVariants({ variant: "outline" })}>
        {t("submit")}
      </button>
    </form>
  );
}
