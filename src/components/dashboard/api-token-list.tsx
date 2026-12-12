import { getFormatter, getTranslations } from "next-intl/server";
import { EmptyState } from "@/components/catalogue/empty-state";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { Locale } from "@/i18n/routing";
import { revokeApiTokenAction } from "@/server/actions/api-tokens";
import type { OwnApiToken } from "@/server/modules/api-tokens/service";

function statusOf(token: OwnApiToken, now: Date): "active" | "revoked" | "expired" {
  if (token.revokedAt) return "revoked";
  if (token.expiresAt && token.expiresAt <= now) return "expired";
  return "active";
}

export async function ApiTokenList({ tokens, locale }: { tokens: OwnApiToken[]; locale: Locale }) {
  const t = await getTranslations({ locale, namespace: "Dashboard.tokens" });
  const format = await getFormatter({ locale });
  if (tokens.length === 0) return <EmptyState>{t("empty")}</EmptyState>;
  const now = new Date();
  const date = (value: Date) => format.dateTime(value, { dateStyle: "medium" });
  return (
    <ul className="divide-y rounded-md border bg-card">
      {tokens.map((token) => {
        const status = statusOf(token, now);
        return (
          <li
            key={token.id}
            className={cn("flex flex-wrap items-center justify-between gap-3 p-4", status !== "active" && "text-muted-foreground")}
          >
            <div className="min-w-0">
              <p className="font-medium">
                {token.name} <span className="ml-1 text-xs font-normal">{t(`status.${status}`)}</span>
              </p>
              <p className="mt-1 font-mono text-xs break-all">{token.displayPrefix}…</p>
              <p className="mt-1 text-xs">
                {t("created", { date: date(token.createdAt) })} ·{" "}
                {token.lastUsedAt ? t("lastUsed", { date: date(token.lastUsedAt) }) : t("neverUsed")} ·{" "}
                {token.expiresAt ? t(status === "expired" ? "expiredOn" : "expiresOn", { date: date(token.expiresAt) }) : t("neverExpires")}
              </p>
            </div>
            {status === "active" ? (
              <form action={revokeApiTokenAction}>
                <input type="hidden" name="id" value={token.id} />
                <button type="submit" className={buttonVariants({ variant: "destructive" })}>
                  {t("revoke")}
                  <span className="sr-only"> {token.name}</span>
                </button>
              </form>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}
