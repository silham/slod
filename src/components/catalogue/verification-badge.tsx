import { useTranslations } from "next-intl";
import { BadgeCheck, ShieldCheck, Users } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import type { VerificationLevel } from "@/generated/prisma/enums";

const ICONS = {
  COMMUNITY_SUBMITTED: Users,
  METADATA_REVIEWED: BadgeCheck,
  DATA_VALIDATED: ShieldCheck,
} as const;

// Three visibly different treatments; the icon and label carry the meaning too,
// so the level never depends on colour alone.
const VARIANTS = {
  COMMUNITY_SUBMITTED: "outline",
  METADATA_REVIEWED: "default",
  DATA_VALIDATED: "primary",
} as const;

export function VerificationBadge({ level }: { level: VerificationLevel }) {
  const t = useTranslations("Enums");
  const Icon = ICONS[level];
  return (
    <Badge variant={VARIANTS[level]} title={t(`VerificationLevelDescription.${level}`)}>
      <Icon className="size-3.5" aria-hidden="true" />
      {t(`VerificationLevel.${level}`)}
    </Badge>
  );
}
