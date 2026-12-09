import { NextResponse, type NextRequest } from "next/server";
import createMiddleware from "next-intl/middleware";
import { getSessionCookie } from "better-auth/cookies";
import { routing } from "./i18n/routing";
import { publicRecordExists, type RecordKind } from "./server/modules/catalogue/record-exists";
import { isPolicySlug } from "./server/modules/content/policy-slugs";

const intl = createMiddleware(routing);
const LOCALES = routing.locales.join("|");

/** Signed-in areas, with or without a locale prefix. */
const PROTECTED = new RegExp(`^(?:/(?:${LOCALES}))?/(?:dashboard|submit|admin)(?:/|$)`);

/** Public record pages whose existence is checked so unknown records return a real 404. */
const RECORD = new RegExp(`^(?:/(${LOCALES}))?/(datasets|categories|sources|contributors|policies)/([^/]+)/?$`);
const KINDS: Record<string, RecordKind> = {
  datasets: "dataset",
  categories: "category",
  sources: "source",
  contributors: "contributor",
};

/**
 * 1. Optimistic redirect for signed-in areas when no session cookie is
 *    present (a UX shortcut; authorization is enforced in src/server/authz).
 * 2. Real 404s for unknown/archived records: with Cache Components a
 *    request-time notFound() streams after a 200, so the check happens here
 *    and rewrites to /[locale]/missing, whose prerendered output is a 404.
 * 3. Locale negotiation (next-intl).
 */
export default async function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;

  if (PROTECTED.test(pathname) && !getSessionCookie(request)) {
    const prefix = pathname.match(new RegExp(`^/(${LOCALES})(?=/)`))?.[0] ?? "";
    const url = request.nextUrl.clone();
    url.pathname = `${prefix}/sign-in`;
    url.search = `?next=${encodeURIComponent(pathname + search)}`;
    return NextResponse.redirect(url, 307);
  }

  const record = pathname.match(RECORD);
  if (record) {
    const [, locale = routing.defaultLocale, section, rawKey] = record;
    let key: string;
    try {
      key = decodeURIComponent(rawKey!);
    } catch {
      key = "";
    }
    const exists =
      section === "policies" ? isPolicySlug(key) : key.length > 0 && key.length <= 200 && (await publicRecordExists(KINDS[section!]!, key));
    if (!exists) {
      const url = request.nextUrl.clone();
      url.pathname = `/${locale}/missing`;
      url.search = "";
      return NextResponse.rewrite(url);
    }
  }

  return intl(request);
}

export const config = {
  // Skip API routes, Next internals and files with an extension.
  matcher: "/((?!api|_next|_vercel|.*\\..*).*)",
};
