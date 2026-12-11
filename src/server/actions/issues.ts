"use server";

import { getActor } from "@/server/auth/session";
import { reportIssue } from "@/server/modules/administration/issues";

export type ReportState = { status: "idle" | "sent" | "error"; errors?: Record<string, string> };

/** Public "Report a problem" form. The service checks sign-in, published scope and the daily limit. */
export async function reportIssueAction(_prev: ReportState, form: FormData): Promise<ReportState> {
  const value = (k: string) => {
    const v = form.get(k);
    return typeof v === "string" ? v : "";
  };
  const result = await reportIssue(await getActor(), value("datasetId"), { type: value("type"), description: value("description") });
  return result.ok ? { status: "sent" } : { status: "error", errors: result.errors };
}
