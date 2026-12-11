# Deploying SLOD to Coolify

This guide puts SLOD on a VPS managed by [Coolify](https://coolify.io) 4.

## What runs where

| Piece                     | How it runs                                                                          |
| ------------------------- | ------------------------------------------------------------------------------------ |
| Web app                   | Coolify application built from [Dockerfile](Dockerfile)                              |
| PostgreSQL 17             | Coolify database                                                                     |
| Worker and ClamAV         | Coolify Compose resource from [docker-compose.worker.yml](docker-compose.worker.yml) |
| Uploaded files and images | Cloudflare R2                                                                        |
| Email                     | Resend                                                                               |

Put the web app, the database and the worker on the **same server and destination**, so they can reach each other.

## Before you start

- **A server.** ClamAV alone needs about 3 GB of RAM, and building the web app needs a few more for a short time. 8 GB in total is comfortable.
- **A domain** with an A record pointing to the server.
- **A [Resend](https://resend.com) account** with your sending domain verified, and an API key. This is required: without it, sign-up fails in production.
- **A private R2 bucket** with an API token limited to that bucket. Then:
  - Add the CORS rule from [README.md](README.md#uploads-in-production-cloudflare-r2), using your site's address. Browsers upload straight to R2.
  - Add a lifecycle rule that deletes objects under `quarantine/` after a day or two. Do not expire `datasets/` or `images/`.
- **Repository access.** Coolify's GitHub App must be allowed to read this repository.

## 1. Database

1. Add a **PostgreSQL 17** database. Do not make it publicly accessible.
2. Copy its **internal** connection URL. The web app and the worker both use it.
3. Turn on scheduled backups to S3-compatible storage, in a different bucket from the uploads. Restore one once, so you know it works.

## 2. Web app

Add an application from your GitHub App with these settings:

| Setting             | Value                 |
| ------------------- | --------------------- |
| Branch              | `main`                |
| Build pack          | Dockerfile            |
| Base directory      | `/`                   |
| Dockerfile location | `/Dockerfile`         |
| Port                | `3000`                |
| Domain              | `https://your-domain` |

Also check:

- **Preview deployments are off.** A build applies migrations to the database it is given.
- **"Use Docker Build Secrets" is off.** The Dockerfile reads build arguments.

### Environment variables

Coolify makes a new variable available at build time and at runtime. The build needs only the ones marked "yes" below. Turn build time off for the others, so secrets are not recorded in the image history.

| Variable               | Build time | Value                                                 |
| ---------------------- | ---------- | ----------------------------------------------------- |
| `NEXT_PUBLIC_SITE_URL` | yes        | `https://your-domain`, without a trailing slash       |
| `DATABASE_URL`         | yes        | The database's internal URL                           |
| `DIRECT_DATABASE_URL`  | yes        | The same URL                                          |
| `BETTER_AUTH_URL`      | no         | `https://your-domain`                                 |
| `BETTER_AUTH_SECRET`   | no         | Output of `openssl rand -base64 32`                   |
| `SUPER_ADMIN_EMAILS`   | no         | Your email address                                    |
| `RESEND_API_KEY`       | no         | From Resend                                           |
| `EMAIL_FROM`           | no         | `SLOD <no-reply@your-domain>`, on the verified domain |
| `S3_ENDPOINT`          | no         | `https://<account-id>.r2.cloudflarestorage.com`       |
| `S3_REGION`            | no         | `auto`                                                |
| `S3_BUCKET`            | no         | The bucket name                                       |
| `S3_ACCESS_KEY_ID`     | no         | From the R2 token                                     |
| `S3_SECRET_ACCESS_KEY` | no         | From the R2 token                                     |

Optional:

- **GitHub or Google sign-in:** `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET`, or `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`. These **must** be available at build time, because the sign-in pages are built with them. Redeploy after changing them. The callback URL is `https://your-domain/api/auth/callback/github` (or `/google`).
- **Bot check (Cloudflare Turnstile)** on sign-up and "Submit for review": create a widget for your domain in the Cloudflare dashboard, then set `TURNSTILE_SITE_KEY` (build time and runtime) and `TURNSTILE_SECRET_KEY` (runtime only). Set both or neither: with only the secret, nobody can sign up or submit. Redeploy after changing the site key.
- **API rate limit:** `API_RATE_LIMIT_PER_MINUTE` (default 60). Make it available at build time as well as runtime, because the API documentation states the number.
- **Upload limit:** `UPLOAD_MAX_BYTES` (default 104857600), runtime only. Set the same value on the worker.

Do not set `SEED_DEMO`. Upstash is not needed while there is one web instance.

### Deploy

Press **Deploy**. The build applies the database migrations, adds the 12 categories, then builds the site.

The build log may show `You are using the default secret`. This is harmless when `BETTER_AUTH_SECRET` is not available at build time. The running app uses your real secret.

Then check that these load:

- `https://your-domain/`
- `https://your-domain/api/v1/statistics`
- `https://your-domain/sitemap.xml`

A new site has categories and no datasets.

## 3. First administrator

Sign up with the address in `SUPER_ADMIN_EMAILS` and follow the verification link. The account becomes a super administrator once the address is verified.

## 4. Worker and virus scanner

Without the worker, uploaded files, repository checks and validation runs stay queued.

1. Add a resource from the same repository and branch, using the **Docker Compose** build pack (called a build strategy in some versions).
2. Set the base directory to `/` and the Compose file to `/docker-compose.worker.yml`. It needs no domain.
3. Turn on **Connect to predefined network**, so the worker can reach the database.
4. Set these variables:

| Variable               | Value                                  |
| ---------------------- | -------------------------------------- |
| `WORKER_DATABASE_URL`  | The database's internal URL            |
| `S3_ENDPOINT`          | Same as the web app                    |
| `S3_BUCKET`            | Same as the web app                    |
| `S3_ACCESS_KEY_ID`     | Same as the web app                    |
| `S3_SECRET_ACCESS_KEY` | Same as the web app                    |
| `UPLOAD_MAX_BYTES`     | Only if you changed it for the web app |

5. Deploy. The first time, ClamAV downloads its virus signatures, so it can take a few minutes. The worker starts once ClamAV is healthy.

The worker's log should show `worker … ready for …`.

To check that the worker reaches the scanner, open a terminal on the worker container and run:

```bash
python -c "import os, socket; s = socket.create_connection((os.environ['CLAMD_HOST'], 3310), 5); s.sendall(b'zPING\0'); print(s.recv(16))"
```

It should print `b'PONG\x00'`. If it cannot connect although ClamAV is healthy, set `CLAMD_HOST` on this resource to the ClamAV container's name and redeploy.

## 5. Try it end to end

Nobody can review their own submission, so create a second account with a different email address and submit from it.

1. From the second account, submit a dataset from a repository link. The repository check should complete.
2. Submit another with a small CSV file. The file should pass its checks.
3. As the administrator, approve it. It should appear on `/datasets`, and its file should download.

## Updating

- **Auto deploy** builds every push to `main` without waiting for CI. If you want CI to pass first, turn it off and press Deploy yourself.
- **Migrations run during the build**, so the old version runs against the new schema until the new one takes over. Keep migrations additive. If a build fails after the migration step, the database stays migrated.
- **After resetting or restoring the database**, force a rebuild without cache. A cached build skips the migration step.
- **Rolling back** in Coolify restores the old app, not the old database.
- **Changing `NEXT_PUBLIC_SITE_URL`** or the sign-in credentials needs a redeploy, not only a restart.
- To avoid rebuilding the worker on every push, set its watch paths to `worker/**` and `docker-compose.worker.yml`.

## Troubleshooting

| Symptom                                          | Likely cause                                                                                                             |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------ |
| Build cannot resolve or reach the database       | App and database are on different servers or destinations, or Coolify's option to include network hosts in builds is off |
| Sign-up shows an error                           | `RESEND_API_KEY` or `EMAIL_FROM` is missing, or the domain is not verified                                               |
| File upload fails in the browser                 | The R2 CORS rule does not list your site's exact address                                                                 |
| Submissions or files stay at "checking"          | The worker is not running, or ClamAV is unhealthy (often too little memory)                                              |
| Sign-in buttons for GitHub or Google do not show | Their variables were not available at build time                                                                         |

## Things to know

- **A staging copy is not hidden from search engines.** Protect it, or do not give it a public domain.
- **Cloudflare proxy.** If you put it in front of the site, tell Coolify's Traefik proxy to trust Cloudflare's addresses. Otherwise the API rate limit counts all visitors behind one Cloudflare address as one client.
