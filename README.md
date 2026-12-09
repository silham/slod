# SLOD — Sri Lanka Open Data Directory

An independent, community-driven catalogue of datasets about Sri Lanka. SLOD records metadata, provenance, review and validation for each dataset. The data itself usually stays on its original host (Hugging Face, GitHub, Zenodo or an institution's website). The product specification is in [Project-overview.md](Project-overview.md).

SLOD is not an official Government of Sri Lanka service. Nothing in the code or copy may imply that it is.

## Status

| Milestone                    | Scope                                                                                                       | State   |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------- | ------- |
| M0 Foundation                | Schema and migrations, auth, i18n, design system, core libraries, seed, CI                                  | Done    |
| M1 Public read path          | Home, discovery and search, dataset pages, categories, sources, contributors, content pages, usage counters | Done    |
| M2 Worker and submission     | Python worker, provider adapters, `/submit`, uploads, contributor dashboard                                 | Next    |
| M3 Review and admin          | Review queue, admin pages, audit viewer                                                                     | Planned |
| M4 Validation and monitoring | Full validation suite, availability checks                                                                  | Planned |
| M5 Public API and SEO        | `/api/v1`, OpenAPI, sitemap, robots                                                                         | Planned |

## Stack

- **Next.js 16** (App Router, Cache Components, Partial Prefetching) with TypeScript in strict mode
- **PostgreSQL 17** through **Prisma 7** (`prisma-client` generator and the `pg` driver adapter), with full-text search in raw SQL
- **Better Auth**: email and password with required verification, magic links, optional GitHub and Google sign-in, and roles
- **next-intl**: every UI string lives in `messages/<locale>.json`. English ships first; Sinhala and Tamil can be added without changing URLs.
- **Tailwind CSS v4** and shadcn/ui (Base UI)
- **Vitest** for unit and integration tests; **Playwright** with axe for end-to-end and accessibility tests

## Getting started

Prerequisites: Node.js 22.12 or later, pnpm 12, and Docker.

```bash
pnpm install
cp .env.example .env              # then set BETTER_AUTH_SECRET (openssl rand -base64 32)
pnpm db:up                        # Postgres on localhost:5442
psql postgresql://slod:slod@localhost:5442/slod -c "CREATE DATABASE slod_shadow"   # used by db:drift
pnpm db:deploy                    # apply migrations, including the search SQL
SEED_DEMO=true pnpm db:seed       # 12 categories, plus demo data when SEED_DEMO=true
pnpm dev
```

Without `SEED_DEMO=true`, the seed creates only the 12 spec categories and the site shows real zeros and empty states. The demo seed refuses to run when `NODE_ENV=production`.

In development, verification and magic-link emails are printed to the server console when `RESEND_API_KEY` is unset. To bootstrap the first administrator, list the address in `SUPER_ADMIN_EMAILS`. The account is promoted once its email is verified.

## Scripts

| Script                                              | Purpose                                                                                  |
| --------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `pnpm dev` / `pnpm build` / `pnpm start`            | Run, build or serve the app (the build reads the database to prerender pages)            |
| `pnpm typecheck`                                    | Generate route types, then run `tsc --noEmit`                                            |
| `pnpm lint` / `pnpm format` / `pnpm format:check`   | ESLint and Prettier                                                                      |
| `pnpm test`                                         | Unit tests (no database)                                                                 |
| `pnpm test:integration`                             | Data-layer tests against `DATABASE_URL`; needs the demo seed                             |
| `pnpm test:e2e`                                     | Playwright and axe. Starts `pnpm start` unless `E2E_BASE_URL` points at a running server |
| `pnpm db:migrate`                                   | Create a migration in development                                                        |
| `pnpm db:deploy` / `pnpm db:seed` / `pnpm db:reset` | Apply migrations, seed, or reset the database                                            |
| `pnpm db:drift`                                     | Fail if `schema.prisma` and the migrations disagree (needs `SHADOW_DATABASE_URL`)        |

## Project layout

```
content/<locale>/          Long-form pages (about, methodology, policies) as Markdown
messages/<locale>.json     UI strings
prisma/                    Schema, migrations (including raw SQL for search), seed
src/app/[locale]/          Routes
src/app/api/               Auth handler, outbound-link redirects, usage beacon
src/components/            UI only, with no data access
src/server/
  auth/                    Better Auth config and session helpers
  authz/                   Roles and the single permission policy: can(actor, action, resource)
  lib/                     url-guard (SSRF pre-check), audit, jobs queue, email
  modules/catalogue/       Published-scope queries, record existence checks
  modules/discovery/       Search parameters and full-text search
  modules/content/         Markdown content loader
  modules/usage/           Privacy-light daily counters
src/proxy.ts               Locale routing, optimistic auth redirect, real 404s for unknown records
tests/{unit,integration,e2e}/
```

## Rules the code depends on

- **Published scope.** Every public read goes through `src/server/modules/catalogue/published.ts`. Archived datasets, private sources and publications, and every submission must be unreachable from public pages, search, statistics and prerendering. `tests/integration/published-scope.test.ts` covers archived datasets and `tests/integration/private-provenance.test.ts` covers private sources and publications. Submissions have no public read path yet; their test arrives with the submission flow (M2).
- **Authorization runs on the server.** Every server action, route handler and protected loader calls `can()`, `authorize()` or `requirePageAccess()`. Hiding UI is cosmetic only, and so is the session-cookie redirect in `proxy.ts`.
- **Audit in the same transaction.** Use `recordAudit(tx, …)` inside the transaction that makes the change.
- **No fabricated data.** Statistics are live counts. The code never assigns an open licence by default. Unknown values are shown as unknown.
- **No hardcoded UI strings.** Add keys to `messages/en.json`, and put long-form copy in `content/en/`.
- **Outbound URLs.** Contributor URLs are checked with `url-guard.ts`. Actual fetching happens only in the worker (M2), through its own hardened fetcher.

## Next.js behaviours worth knowing

- With Cache Components, data and `params` reads sit inside a `'use cache'` scope or a `<Suspense>` boundary. Catalogue queries are cached and tagged `catalogue`.
- A `notFound()` at request time is sent with status 200 and `noindex`. To return real 404s for unknown or archived records, `proxy.ts` checks existence first and rewrites to `/[locale]/missing`, whose prerendered output is a 404. Record pages and `/datasets` set `instant = false` and render before streaming, so discovery works without JavaScript.
- The 404 page body is rendered client-side. The status code and `noindex` are correct, but visitors without JavaScript see an empty page.

## Environment

See [.env.example](.env.example). For production you need `DATABASE_URL` (pooled), `DIRECT_DATABASE_URL`, `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, `NEXT_PUBLIC_SITE_URL`, `RESEND_API_KEY` and `EMAIL_FROM`. The OAuth credentials are optional.
