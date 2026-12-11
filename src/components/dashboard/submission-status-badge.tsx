import { useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";
import type { SubmissionStatus } from "@/generated/prisma/enums";

const VARIANTS = {
  DRAFT: "outline",
  SUBMITTED: "default",
  UNDER_REVIEW: "default",
  NEEDS_CHANGES: "warning",
  APPROVED: "primary",
  REJECTED: "destructive",
  ARCHIVED: "muted",
} as const satisfies Record<SubmissionStatus, string>;

/** The one status → badge mapping used by the dashboard and the admin queue. */
export function SubmissionStatusBadge({ status }: { status: SubmissionStatus }) {
  const t = useTranslations("Enums");
  return <Badge variant={VARIANTS[status]}>{t(`SubmissionStatus.${status}`)}</Badge>;
}
