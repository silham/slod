import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getFormatter, getTranslations, setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { asLocale } from "@/i18n/routing";
import { DatasetList } from "@/components/catalogue/dataset-card";
import { EmptyState } from "@/components/catalogue/empty-state";
import { Section } from "@/components/catalogue/section";
import { ContributorAvatar } from "@/components/catalogue/contributor-avatar";
import { Badge } from "@/components/ui/badge";
import { getContributorByUsername, getPrerenderDirectorySlugs, withPlaceholder } from "@/server/modules/catalogue/queries";

/**
 * Unknown or archived records get a real HTTP 404 from `src/proxy.ts`, which
 * checks existence and rewrites to the prerendered `/missing` page. The page
 * still calls `notFound()` as a fallback (soft 404 under Cache Components).
 * Navigation is blocking by design (`instant = false`); the data is cached.
 */
export const instant = false;

export async function generateStaticParams() {
  const { contributors } = await getPrerenderDirectorySlugs();
  return withPlaceholder(contributors).map((username) => ({ username }));
}

export async function generateMetadata({ params }: PageProps<"/[locale]/contributors/[username]">): Promise<Metadata> {
  const profile = await getContributorByUsername((await params).username);
  if (!profile) return {};
  return {
    title: profile.displayName,
    description: profile.bio ?? undefined,
    alternates: { canonical: `/contributors/${profile.username}` },
  };
}

export default async function ContributorPage({ params }: PageProps<"/[locale]/contributors/[username]">) {
  const { locale: rawLocale, username } = await params;
  const locale = asLocale(rawLocale);
  setRequestLocale(locale);
  const profile = await getContributorByUsername(username);
  if (!profile) notFound();

  const t = await getTranslations({ locale, namespace: "Contributors" });
  const tCommon = await getTranslations({ locale, namespace: "Common" });
  const format = await getFormatter({ locale });
  // A connected account is proof of ownership; a typed username is only a claim.
  const github = profile.connectedGithub ?? profile.githubUsername;
  const links = [
    profile.website && { label: t("website"), href: profile.website },
    github && {
      label: profile.connectedGithub ? t("githubConnected", { username: github }) : t("github"),
      href: `https://github.com/${encodeURIComponent(github)}`,
    },
    profile.huggingfaceUsername && {
      label: t("huggingface"),
      href: `https://huggingface.co/${encodeURIComponent(profile.huggingfaceUsername)}`,
    },
  ].filter(Boolean) as { label: string; href: string }[];

  return (
    <>
      <div className="border-b bg-card">
        <div className="container-page flex flex-wrap items-start gap-5 py-10">
          <ContributorAvatar name={profile.displayName} image={profile.image} className="size-16 text-xl" />
          <div className="min-w-0 flex-1">
            <nav aria-label="Breadcrumb" className="mb-2 text-sm text-muted-foreground">
              <Link href="/contributors" className="hover:underline">
                {t("title")}
              </Link>
            </nav>
            <h1 className="heading-serif text-3xl sm:text-4xl">{profile.displayName}</h1>
            <p className="text-sm text-muted-foreground">@{profile.username}</p>
            {profile.organization || profile.affiliationText ? (
              <p className="mt-2 flex flex-wrap items-center gap-2 text-sm">
                <span>{profile.organization?.name ?? profile.affiliationText}</span>
                {profile.affiliationVerifiedAt || profile.organization?.verified ? (
                  <Badge variant="primary">{t("affiliationVerified")}</Badge>
                ) : (
                  <Badge variant="muted">{t("affiliationUnverified")}</Badge>
                )}
              </p>
            ) : null}
            {profile.bio ? <p className="mt-3 max-w-2xl">{profile.bio}</p> : null}
            <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm">
              {links.map((l) => (
                <li key={l.label}>
                  <a href={l.href} target="_blank" rel="noopener noreferrer nofollow ugc" className="text-primary hover:underline">
                    {l.label}
                    <span className="sr-only"> {tCommon("externalLinkHint")}</span>
                  </a>
                </li>
              ))}
              <li className="text-muted-foreground">
                {t("memberSince", { date: format.dateTime(profile.createdAt, { month: "long", year: "numeric" }) })}
              </li>
            </ul>
          </div>
        </div>
      </div>
      <div className="container-page">
        <Section id="datasets" title={t("datasetsHeading")}>
          {profile.datasets.length > 0 ? <DatasetList datasets={profile.datasets} /> : <EmptyState>{t("datasetsNone")}</EmptyState>}
        </Section>
        {profile.history.length > 0 ? (
          <Section id="history" title={t("historyHeading")}>
            <ol className="space-y-2 border-l pl-4 text-sm">
              {profile.history.map((h) => (
                <li key={h.id}>
                  <time dateTime={h.publishedAt.toISOString()} className="text-muted-foreground">
                    {format.dateTime(h.publishedAt, { dateStyle: "medium" })}
                  </time>{" "}
                  —{" "}
                  <Link href={`/datasets/${h.dataset.slug}`} className="hover:underline">
                    {t("historyItem", { version: h.version, title: h.dataset.title })}
                  </Link>
                </li>
              ))}
            </ol>
          </Section>
        ) : null}
      </div>
    </>
  );
}
