import { getTranslations } from "next-intl/server";
import type { Locale } from "@/i18n/routing";
import { codeText, hasCode } from "@/i18n/codes";

/** Shared pieces of the admin screens. Server components only. */

export const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export const pageNumber = (v: string | string[] | undefined) => Math.max(1, Number.parseInt(one(v) ?? "1", 10) || 1);

/** The `?done=` / `?error=` banner an admin action redirects back with. */
export async function ActionNotice({ locale, done, error }: { locale: Locale; done?: string; error?: string }) {
  const t = await getTranslations({ locale, namespace: "Admin.common.done" });
  const errorsT = await getTranslations({ locale, namespace: "Submit.errors" });
  if (error) {
    return (
      <p role="alert" className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive">
        {codeText(errorsT, error, "generic")}
      </p>
    );
  }
  if (done && hasCode(t, done)) {
    return (
      <p role="status" className="rounded-lg bg-primary/10 p-3 text-sm text-primary">
        {t(done as never)}
      </p>
    );
  }
  return null;
}

export function PageHeading({ title, intro }: { title: string; intro?: string }) {
  return (
    <div>
      <h1 className="text-3xl font-semibold tracking-tight">{title}</h1>
      {intro ? <p className="mt-2 text-muted-foreground">{intro}</p> : null}
    </div>
  );
}

export function Panel({ title, children, id }: { title: string; children: React.ReactNode; id: string }) {
  return (
    <section aria-labelledby={`${id}-heading`} className="space-y-3 rounded-xl border bg-card p-5">
      <h2 id={`${id}-heading`} className="text-lg font-semibold">
        {title}
      </h2>
      {children}
    </section>
  );
}

export const inputClass =
  "mt-1 block w-full rounded-lg border bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring";

export function Skeleton({ className = "h-64" }: { className?: string }) {
  return <div className={`mt-8 animate-pulse rounded-xl bg-muted ${className}`} aria-hidden="true" />;
}
