import { getFormatter, getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/catalogue/empty-state";
import { isEditable } from "@/server/modules/contributions/state";
import { submissionTitle, type listOwnSubmissions } from "@/server/modules/contributions/service";

type Row = Awaited<ReturnType<typeof listOwnSubmissions>>[number];

export async function SubmissionList({ rows, locale }: { rows: Row[]; locale: Locale }) {
  const t = await getTranslations({ locale, namespace: "Dashboard" });
  const enums = await getTranslations({ locale, namespace: "Enums" });
  const format = await getFormatter({ locale });
  if (rows.length === 0) return <EmptyState>{t("noSubmissions")}</EmptyState>;
  return (
    <ul className="divide-y rounded-xl border bg-card">
      {rows.map((s) => {
        const title = s.kind === "UPDATE" && s.dataset ? s.dataset.title : (submissionTitle(s) ?? t("untitled"));
        const editable = isEditable(s.status);
        return (
          <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
            <div className="min-w-0">
              <Link href={`/dashboard/submissions/${s.id}`} className="font-medium hover:underline">
                {title}
              </Link>
              <p className="mt-1 text-xs text-muted-foreground">
                {enums(`SubmissionType.${s.type}`)}
                {s.kind === "UPDATE" ? ` · ${enums("SubmissionKind.UPDATE")}` : ""} ·{" "}
                {t("updated", { date: format.dateTime(s.updatedAt, { dateStyle: "medium" }) })}
              </p>
            </div>
            <div className="flex items-center gap-3">
              <Badge variant={s.status === "NEEDS_CHANGES" ? "warning" : s.status === "APPROVED" ? "primary" : "muted"}>
                {enums(`SubmissionStatus.${s.status}`)}
              </Badge>
              {editable ? (
                <Link href={`/submit/${s.id}`} className="text-sm text-primary hover:underline">
                  {t("continueEditing")}
                </Link>
              ) : null}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
