# SLOD — Sri Lanka Open Data Directory

An independent, community-driven catalogue of datasets about Sri Lanka. SLOD records metadata, provenance, review and validation for each dataset. The data itself usually stays on its original host (Hugging Face, GitHub, Zenodo or an institution's website). The product specification is in [Project-overview.md](Project-overview.md).

SLOD is not an official Government of Sri Lanka service. Nothing in the code or copy may imply that it is.

## Status

| Milestone                    | Scope                                                                                                       | State |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------- | ----- |
| M0 Foundation                | Schema and migrations, auth, i18n, design system, core libraries, seed, CI                                  | Done  |
| M1 Public read path          | Home, discovery and search, dataset pages, categories, sources, contributors, content pages, usage counters | Done  |
| M2 Worker and submission     | Python worker, provider adapters, `/submit`, uploads, contributor dashboard                                 | Done¹ |
| M3 Review and admin          | Review queue, admin pages, audit viewer                                                                     | Done  |
| M4 Validation and monitoring | Full validation suite, availability checks                                                                  | Done¹ |
| M5 Public API and SEO        | `/api/v1`, OpenAPI, sitemap, robots                                                                         | Done  |

¹ Needs the worker running. Without it, uploaded files, repository checks, validation runs and availability checks stay queued. Production deployment is described in [DEPLOY.md](DEPLOY.md).

## Stack

- **Next.js 16** (App Router, Cache Components, Partial Prefetching) with TypeScript in strict mode
- **PostgreSQL 17** through **Prisma 7** (`prisma-client` generator and the `pg` driver adapter), with full-text search in raw SQL
- **Better Auth**: email and password with required verification, magic links, optional GitHub and Google sign-in, and roles
- **next-intl**: every UI string lives in `messages/<locale>.json`. English ships first; Sinhala and Tamil can be added without changing URLs.
- **Tailwind CSS v4** and shadcn/ui (Base UI)
- **Vitest** for unit and integration tests; **Playwright** with axe for end-to-end and accessibility tests
- **Python worker** (`worker/`): job queue on the Postgres `jobs` table, provider adapters (Hugging Face, GitHub, Zenodo, any web page), file validation with ClamAV; tested with pytest and linted with ruff
- **Object storage**: Cloudflare R2 in production (S3 API, presigned uploads); a local S3 gateway (VersityGW) in development and CI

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

### Uploads and the worker (optional locally)

```bash
docker compose --profile worker up -d   # S3 gateway on localhost:9100, ClamAV, and the worker
pnpm storage:init                       # create the bucket and its CORS rule (local gateway only)
```

Without these, the site still runs: upload buttons report that storage is unavailable, and repository links wait for a worker. The first ClamAV start downloads signatures and takes a few minutes. Worker tests: `cd worker && docker build --build-arg INSTALL_DEV=true -t slod-worker:dev .`, then `docker run --rm -v "$PWD":/app -w /app slod-worker:dev pytest -q -m "not db and not network"`. Add `--network slod-dev_default -e DATABASE_URL=postgresql://slod:slod@postgres:5432/slod` and `-m db` for the database tests.

### Validation and monitoring

- **Validation runs.** Approving a dataset, or choosing "Run validation" on its admin page, queues a `dataset.validate` job. The worker checks the metadata, the licence, the repository and source links, and up to `VALIDATION_MAX_FILES` data files. Hosted files are read from storage. External files are downloaded up to `VALIDATION_MAX_EXTERNAL_BYTES` and parsed, but not virus-scanned. Results are stored as message codes and translated from the `Quality` namespace in `messages/en.json`; `tests/unit/quality-codes.test.ts` fails if the worker writes a code that has no message.
- **Data validated.** This level needs the latest automated run to cover the current version, with no required check failing and at least one file read.
- **Availability checks.** The worker queues `availability.check` for published datasets every `AVAILABILITY_INTERVAL_HOURS`, and editors can request one. A failed check is recorded and shown, and never unpublishes a dataset.
- **Reviewer findings.** These are recorded on the admin dataset page and appear in the public Quality Report.

In development, verification and magic-link emails are printed to the server console when `RESEND_API_KEY` is unset. To bootstrap the first administrator, list the address in `SUPER_ADMIN_EMAILS`. The account is promoted once its email is verified.

### Public API and SEO

- **API.** The catalogue endpoints of `/api/v1` serve published records only, as JSON: `datasets`, `datasets/{slug}`, `datasets/{slug}/versions`, `search`, `categories`, `sources`, `sources/{slug}`, `contributors`, `statistics`, and `collections` (501 until Phase 2). Handlers live in `src/app/api/v1/`, shared code in `src/server/api/`. Dataset filters reuse `discovery/` so they match the `/datasets` page. Responses go through explicit serializers in `src/server/api/dto.ts`: a field reaches the API only if it is listed there. Contributors who have not made their profile public are credited by display name only.
- **Strict parameters and one error shape.** Unknown, repeated or invalid query parameters are a 400 rather than being ignored. Every error is `{ error: { code, message, details? } }`, including 404 for unknown API paths and 405 for a method a path does not offer (catalogue paths are GET only). Submission errors add `unauthorized`, `forbidden`, `conflict`, `validation_failed` and a few more; every code is listed once in `ERROR_CODES` (`src/server/api/envelope.ts`), which the OpenAPI document and its test share.
- **Rate limits.** Each client may make `API_RATE_LIMIT_PER_MINUTE` requests per minute, keyed by a salted hash of its IP address. Authenticated requests are counted against the address first, and writes also against their token (`API_WRITE_RATE_LIMIT_PER_MINUTE`, default 30; see below). Set `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` in production so the limit is shared across serverless instances; without them it is kept per instance, and a warning is logged. The client address comes from the first `X-Forwarded-For` entry, which is correct behind Vercel; behind another proxy, check that the proxy overwrites that header. Responses are not cached by shared caches, because they carry per-client rate-limit headers; the data under them is cached.
- **Submission API.** Contributors can submit through `/api/v1/submissions` (create, `PATCH` metadata, repository link, file upload by presigned `PUT`, submit, delete a draft) with a personal access token, for all four flows: new dataset from a repository, new dataset from files, a government-source suggestion, and an update to the user's own published dataset. It is a thin layer over the same contribution services the website uses (`src/server/modules/contributions/`), which still check permission, ownership, status and the daily limits; nothing is re-implemented. Everything is still reviewed by a person, and there is no Turnstile for token requests.
  - **Tokens.** Created and revoked at `/dashboard/tokens`; the service is `src/server/modules/api-tokens/`. A token is `slod_pat_` plus 43 random characters, shown once and stored only as a SHA-256 hash (`api_tokens`). At most five are active per account; they can expire, are revoked when an account is suspended, and `lastUsedAt` is written at most every five minutes. Creating and revoking are audited; the secret never is.
  - **Request handling.** `authedRoute` in `src/server/api/auth-route.ts` wraps every submission handler: per-address limit, bearer parsing, token check (one generic 401 for unknown, revoked or expired tokens), a 403 for unverified email on writes, then the per-token write limit. Responses are `Cache-Control: no-store` and carry no CORS headers, so tokens are for scripts and servers, not browsers. `readJson` (`body.ts`) enforces content type, size and strict schemas; `service-errors.ts` maps the services' field codes to HTTP statuses by code.
  - **Slugs, not ids.** The API takes and returns slugs (`category`, `sources[].source`, `dataset`); `src/server/api/submissions.ts` translates at the boundary and merges `PATCH` bodies into the stored draft (`null` removes a key). Owner responses come from `submission-dto.ts`, which lists what a contributor may see: never storage keys, internal ids or reviewer notes other than the decision note.
  - **Tests.** `tests/integration/submissions-api.test.ts` calls the route handlers directly and checks every response against the OpenAPI schema; the upload cases run only when S3 storage is configured. `tests/e2e/tokens.spec.ts` covers the dashboard page.
- **Documentation.** The OpenAPI 3.1 document is at `/api/v1/openapi.json` and is built in `src/server/api/openapi.ts`. `/developers` renders it with the guide in `content/en/developers.md`, and `/api/docs` redirects there. `tests/unit/openapi.test.ts` fails if the spec and the route files disagree: the methods each route file exports must match its documented operations, every submission operation must declare `security`, and no `$defs` may leak into the document. Request-body schemas in the spec are generated from the same zod schemas the server validates with (`src/server/api/submission-schemas.ts`).
- **Sitemap and robots.** `/sitemap.xml` lists static pages, policies and published records only. It is cached for hours and refreshed when the catalogue changes. `/robots.txt` keeps crawlers out of account, review and API paths, and out of the whole site on non-production Vercel deployments (`VERCEL_ENV`). Filtered, sorted and paged `/datasets` URLs are `noindex, follow`; the plain listing is canonical.
- **Site URL.** Canonical URLs, the sitemap, robots and API links use `NEXT_PUBLIC_SITE_URL`, which is read at build time. Set it before building each deployment.

## Scripts

| Script                                              | Purpose                                                                                                                                                                                                                                                              |
| --------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm dev` / `pnpm build` / `pnpm start`            | Run, build or serve the app (the build reads the database to prerender pages)                                                                                                                                                                                        |
| `pnpm typecheck`                                    | Generate route types, then run `tsc --noEmit`                                                                                                                                                                                                                        |
| `pnpm lint` / `pnpm format` / `pnpm format:check`   | ESLint and Prettier                                                                                                                                                                                                                                                  |
| `pnpm test`                                         | Unit tests (no database)                                                                                                                                                                                                                                             |
| `pnpm test:integration`                             | Data-layer tests against `DATABASE_URL`; needs the demo seed                                                                                                                                                                                                         |
| `pnpm test:e2e`                                     | Playwright and axe. Starts `pnpm start` unless `E2E_BASE_URL` points at a running server. `E2E_STORAGE=1` adds browser uploads; `E2E_WORKER=1` adds the worker checks. Run `pnpm e2e:users` before each local run, or the daily submission limit stops repeated runs |
| `pnpm db:migrate`                                   | Create a migration in development                                                                                                                                                                                                                                    |
| `pnpm db:deploy` / `pnpm db:seed` / `pnpm db:reset` | Apply migrations, seed, or reset the database                                                                                                                                                                                                                        |
| `pnpm db:drift`                                     | Fail if `schema.prisma` and the migrations disagree (needs `SHADOW_DATABASE_URL`)                                                                                                                                                                                    |
| `pnpm storage:init`                                 | Create the local uploads bucket and its CORS rule (refuses non-local endpoints)                                                                                                                                                                                      |
| `pnpm e2e:users`                                    | Create the verified e2e accounts and clear their earlier submissions (local DB only)                                                                                                                                                                                 |

## Project layout

```
content/<locale>/          Long-form pages (about, methodology, policies) as Markdown
messages/<locale>.json     UI strings
prisma/                    Schema, migrations (including raw SQL for search), seed
scripts/                   Local storage setup and e2e accounts
worker/                    Python worker: queue, safe_fetch, adapters, file checks, ClamAV client
src/app/[locale]/          Routes
src/app/api/               Auth handler, outbound-link redirects, usage beacon
src/components/            UI only, with no data access
src/server/
  auth/                    Better Auth config and session helpers
  authz/                   Roles and the single permission policy: can(actor, action, resource)
  lib/                     url-guard (SSRF pre-check), audit, jobs queue, email, storage (presigned URLs)
  modules/contributions/   Submissions, drafts, uploads, timeline
  modules/contributors/    Contributor profiles
  modules/catalogue/       Published-scope queries, record existence checks
  modules/discovery/       Search parameters and full-text search
  modules/content/         Markdown content loader
  modules/usage/           Privacy-light daily counters
src/proxy.ts               Locale routing, optimistic auth redirect, real 404s for unknown records
tests/{unit,integration,e2e}/
```

## Rules the code depends on

- **Published scope.** Every public read goes through `src/server/modules/catalogue/published.ts`. Archived datasets, private sources and publications, and every submission must be unreachable from public pages, search, statistics and prerendering. `tests/integration/published-scope.test.ts` covers archived datasets and `tests/integration/private-provenance.test.ts` covers private sources and publications. `tests/integration/contributions.test.ts` checks that no submission, in any status, reaches search or statistics, and that suggested sources stay private.
- **Authorization runs on the server.** Every server action, route handler and protected loader calls `can()`, `authorize()` or `requirePageAccess()`. Hiding UI is cosmetic only, and so is the session-cookie redirect in `proxy.ts`.
- **Audit in the same transaction.** Use `recordAudit(tx, …)` inside the transaction that makes the change.
- **No fabricated data.** Statistics are live counts. The code never assigns an open licence by default. Unknown values are shown as unknown.
- **No hardcoded UI strings.** Add keys to `messages/en.json`, and put long-form copy in `content/en/`.
- **Outbound URLs.** Contributor URLs are checked with `url-guard.ts`. Actual fetching happens only in the worker, through `safe_fetch`: http(s) only, private and metadata ranges blocked, the resolved IP pinned, every redirect re-checked, and size and time capped.
- **Uploaded files are never trusted.** Browsers upload straight to `quarantine/` with a presigned PUT. The worker checks size, checksum, content signature and archive limits, scans with ClamAV, and parses the data. Only then does it write the bytes it checked to `datasets/`. A file is never accepted without a completed scan.

## Next.js behaviours worth knowing

- With Cache Components, data and `params` reads sit inside a `'use cache'` scope or a `<Suspense>` boundary. Catalogue queries are cached and tagged `catalogue`.
- A `notFound()` at request time is sent with status 200 and `noindex`. To return real 404s for unknown or archived records, `proxy.ts` checks existence first and rewrites to `/[locale]/missing`, whose prerendered output is a 404. Record pages and `/datasets` set `instant = false` and render before streaming, so discovery works without JavaScript.
- The 404 page body is rendered client-side. The status code and `noindex` are correct, but visitors without JavaScript see an empty page.

## Featured images

Datasets and top-level categories can have a featured image, shown beside the dataset in lists. A list uses the dataset's image, else its category's, else one of the built-in images in `public/images/defaults/` (picked from the dataset id, so it does not change between visits). Contributors propose an image with a submission and it is reviewed with it; editors set one on a dataset's admin page; administrators set category images under Admin → Categories.

The web app re-encodes every upload with `sharp` (so it needs a Node runtime) to an 800×450 WebP and stores only that, under `images/` in the same bucket; the original is never stored. Uploads are capped at 4 MB and need the `S3_*` settings, but no CORS rule or worker. Images are served by `/api/images/…`, which checks who may see them. Do not add a lifecycle rule that expires `images/`.

## Deployment

[DEPLOY.md](DEPLOY.md) describes how to run SLOD on Coolify: the web app ([Dockerfile](Dockerfile)), PostgreSQL, and the worker with ClamAV ([docker-compose.worker.yml](docker-compose.worker.yml)).

## Uploads in production (Cloudflare R2)

Create a private bucket and an API token limited to it. Set `S3_ENDPOINT=https://<account-id>.r2.cloudflarestorage.com`, `S3_REGION=auto`, `S3_BUCKET`, `S3_ACCESS_KEY_ID` and `S3_SECRET_ACCESS_KEY` for both the web app and the worker. Browsers upload directly to R2, so the bucket needs this CORS rule (R2 dashboard → bucket → Settings → CORS policy), with your site's origin:

```json
[
  {
    "AllowedOrigins": ["https://your-site.example"],
    "AllowedMethods": ["PUT"],
    "AllowedHeaders": ["Content-Type"],
    "ExposeHeaders": ["ETag"],
    "MaxAgeSeconds": 3600
  }
]
```

Each presigned PUT is signed for the declared file size, so a store that enforces signed headers refuses any other body (verified against the local gateway; not yet tested on R2). The web app also checks the stored object's size when the upload completes, and the worker checks it again.

Uploads that are started but never completed stay in `quarantine/`. Add an R2 lifecycle rule that deletes objects under the `quarantine/` prefix after a day or two; accepted files live under `datasets/` and are not affected.

**ClamAV limits.** clamd stops scanning content past its limits and, by default, reports it clean. Uploads are capped at 100 MiB (`UPLOAD_MAX_BYTES`), equal to clamd's default `MaxFileSize`. ZIP limits stay inside clamd's defaults: 100 MiB per entry and 400 MiB in total (`ZIP_MAX_ENTRY_BYTES`, `ZIP_MAX_TOTAL_BYTES`). If you raise any of these, raise `MaxFileSize`, `MaxScanSize` and `StreamMaxLength` in `clamd.conf` to match. On the production scanner, also set `AlertExceedsMax yes` so over-limit content is reported rather than passed.

## Environment

See [.env.example](.env.example). For production you need `DATABASE_URL` (pooled), `DIRECT_DATABASE_URL`, `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, `NEXT_PUBLIC_SITE_URL`, `RESEND_API_KEY` and `EMAIL_FROM`. The OAuth credentials are optional. Uploads need the `S3_*` settings above. The worker needs `WORKER_DATABASE_URL` (a direct, non-pooled connection), the same `S3_*` settings, and `CLAMD_HOST`/`CLAMD_PORT`. The following worker settings are optional:

| Setting                         | Default | What it controls                             |
| ------------------------------- | ------- | -------------------------------------------- |
| `VALIDATION_BUDGET_SECONDS`     | 600     | Time limit for one validation run            |
| `VALIDATION_MAX_FILES`          | 5       | Data files checked per run                   |
| `VALIDATION_MAX_EXTERNAL_BYTES` | 50 MB   | Largest external file downloaded             |
| `AVAILABILITY_INTERVAL_HOURS`   | 24      | How often each published dataset is checked  |
| `SCHEDULER_SECONDS`             | 300     | How often the scheduler looks for due checks |
| `SCHEDULER_BATCH`               | 20      | Checks queued per scheduler pass             |
