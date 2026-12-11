import { useTranslations } from "next-intl";
import { Check, Minus, X } from "lucide-react";
import { cn } from "@/lib/utils";
import type { FileStatus, InspectionStatus, SubmissionStatus } from "@/generated/prisma/enums";

type StepState = "done" | "current" | "todo" | "warning" | "stopped";

/**
 * Where a submission is in the real review workflow:
 *   Draft → Submitted → Under review → Decision (Published / Changes requested / Rejected).
 * Automated checks (repository inspection, file validation) run while the
 * submission is a draft, so they are shown as a line under that step.
 * State is spelled out in text and icons, never colour alone.
 */
export function SubmissionProgress({
  status,
  inspectionStatus,
  fileStatuses,
}: {
  status: SubmissionStatus;
  inspectionStatus: InspectionStatus | null;
  fileStatuses: FileStatus[];
}) {
  const t = useTranslations("Dashboard.progress");

  const order: Record<SubmissionStatus, number> = {
    DRAFT: 0,
    SUBMITTED: 1,
    UNDER_REVIEW: 2,
    NEEDS_CHANGES: 3,
    APPROVED: 3,
    REJECTED: 3,
    ARCHIVED: 3,
  };
  const at = order[status];
  const stateOf = (i: number): StepState => (i < at ? "done" : i === at ? "current" : "todo");

  const decision =
    status === "APPROVED"
      ? { label: t("published"), state: "done" as StepState }
      : status === "NEEDS_CHANGES"
        ? { label: t("changesRequested"), state: "warning" as StepState }
        : status === "REJECTED"
          ? { label: t("rejected"), state: "stopped" as StepState }
          : status === "ARCHIVED"
            ? { label: t("archived"), state: "stopped" as StepState }
            : { label: t("decision"), state: "todo" as StepState };

  const checks = automatedChecks(inspectionStatus, fileStatuses);

  const steps = [
    { key: "draft", label: t("draft"), state: stateOf(0), detail: checks ? t(`checks.${checks}`) : null },
    { key: "submitted", label: t("submitted"), state: stateOf(1), detail: null },
    { key: "review", label: t("review"), state: stateOf(2), detail: null },
    { key: "decision", label: decision.label, state: decision.state, detail: null },
  ];

  return (
    <section aria-labelledby="progress-heading">
      <h2 id="progress-heading" className="sr-only">
        {t("heading")}
      </h2>
      <ol className="grid gap-px overflow-hidden rounded-md border bg-border md:grid-cols-4">
        {steps.map((step, i) => (
          <li key={step.key} aria-current={step.state === "current" ? "step" : undefined} className="flex gap-3 bg-card p-3">
            <span
              aria-hidden="true"
              className={cn(
                "mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-sm border font-mono text-xs",
                step.state === "done" && "border-primary bg-primary text-primary-foreground",
                step.state === "current" && "border-primary text-primary",
                step.state === "todo" && "border-input text-muted-foreground",
                step.state === "warning" && "border-warning bg-warning-surface text-warning",
                step.state === "stopped" && "border-input bg-muted text-muted-foreground",
              )}
            >
              {step.state === "done" ? (
                <Check className="size-3.5" />
              ) : step.state === "stopped" ? (
                <X className="size-3.5" />
              ) : step.state === "warning" ? (
                <Minus className="size-3.5" />
              ) : (
                i + 1
              )}
            </span>
            <span className="min-w-0 text-sm">
              <span className={cn("block", step.state === "todo" ? "text-muted-foreground" : "font-medium")}>{step.label}</span>
              <span className="block text-xs text-muted-foreground">{t(`state.${step.state}`)}</span>
              {step.detail ? <span className="mt-1 block text-xs text-muted-foreground">{step.detail}</span> : null}
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}

function automatedChecks(inspection: InspectionStatus | null, files: FileStatus[]): "running" | "failed" | "passed" | null {
  if (inspection === null && files.length === 0) return null;
  if (inspection === "FAILED" || files.some((f) => f === "REJECTED")) return "failed";
  if (inspection === "PENDING" || files.some((f) => f !== "ACCEPTED")) return "running";
  return "passed";
}
