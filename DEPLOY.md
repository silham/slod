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
- **API write limit:** `API_WRITE_RATE_LIMIT_PER_MINUTE` (default 30), per access token, for the submission API. Same rule: build time as well as runtime. Access tokens are created by contributors at `/dashboard/tokens`; there is nothing to configure for them.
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
- To deploy from a terminal, or to hand the job to an AI agent, see [Deploying with the Coolify CLI](#deploying-with-the-coolify-cli-for-ai-agents).

## Deploying with the Coolify CLI (for AI agents)

This section is for releasing and changing an existing SLOD deployment with the [`coolify` CLI](https://github.com/coollabsio/coolify-cli). It assumes the web app and worker from sections 2 and 4 already exist and are named `slod-web` and `slod-worker`. If they are named differently, ask the owner.

### Rules

- **Deploy only when the owner asks.** Auto deploy is off, so merging to `main` changes nothing in production until you deploy.
- **Use the CLI, not a Coolify MCP connector.** The connector may be signed in to a different account that has no SLOD.
- **Do not create, delete or move anything in Coolify**, or change its domains, unless the owner asks.
- **Keep secrets and identifiers out of chat, commits and pull requests.** The repository is public. Never use `--show-sensitive`, `-s` or `--debug`, which print secret values. Do not write Coolify UUIDs, server addresses or tokens into the repository; look them up with the CLI when you need them.

### Connect

```bash
coolify context list              # pick the context whose team owns SLOD
coolify context verify --context <name>
```

Add `--context <name>` to each command, or run `coolify context use <name>` once. If there is no working context, the owner creates an API token in Coolify with write and deploy permission, then adds it with `coolify context add` (see `coolify context add --help`). Never ask for the token in chat.

Commands that act on one application take its UUID:

```bash
WEB=$(coolify app list --format json | python3 -c 'import json,sys; print(next(a["uuid"] for a in json.load(sys.stdin) if a["name"]=="slod-web"))')
```

### Release the web app

1. Merge the pull request into `main` and wait for CI to pass.
2. Add or change any environment variable the release needs (next section). Do this **before** deploying, because build-time variables are read during the build.
3. Start the deployment. It prints a deployment UUID:

   ```bash
   coolify deploy name slod-web
   ```

4. Poll until the status is `finished` or `failed`. A build takes several minutes, so check every 15 to 30 seconds:

   ```bash
   coolify deploy get <deployment-uuid> --format json
   ```

   On failure, read the build log: `coolify app deployments logs $WEB`. The build applies migrations before it compiles, so a failed build can still leave the database migrated.

5. Confirm the app is healthy and serving the commit you merged:

   ```bash
   coolify app get $WEB --format json     # "status" should be running:healthy
   for p in / /sign-up /sign-in /api/v1/statistics /sitemap.xml; do
     curl -s -o /dev/null -w "$p %{http_code}\n" https://your-domain$p
   done
   ```

6. If the bot check is on, confirm the server enforces it. This request creates no account and should answer `400` with `MISSING_RESPONSE`:

   ```bash
   curl -s -X POST https://your-domain/api/auth/sign-up/email \
     -H 'content-type: application/json' -H 'origin: https://your-domain' -d '{}'
   ```

   An agent cannot pass the widget itself. Ask the owner to create an account, and to sign in with GitHub if that is enabled.

Redeploy the worker only when `worker/**` or `docker-compose.worker.yml` changed: `coolify deploy name slod-worker`. Its first start can take minutes while ClamAV loads its signatures.

### Environment variables

```bash
coolify app env list $WEB --format json     # names and flags only; values stay hidden
coolify app env create $WEB --key NAME --value "$VALUE" --is-literal --build-time=false
coolify app env update $WEB NAME --value "$VALUE" --is-literal --build-time=false
coolify app env delete $WEB <env-uuid>      # take the uuid from the list
```

- **Choose the build-time flag from the table in section 2.** The CLI makes every variable available at build time and runtime unless you pass `--build-time=false`. Repeat the flags on `update`, because they reset to those defaults.
- **Read values from a shell variable or a file you were given**, not from text you type into a command in front of the owner.
- **Do not use `coolify app env sync --file .env`.** It writes every variable in the file, so a local `.env` would overwrite production's database URL, site address and keys.
- **A change needs a deploy, not a restart,** if the variable is read at build time: `NEXT_PUBLIC_SITE_URL`, the database URLs, the GitHub and Google sign-in credentials and `TURNSTILE_SITE_KEY`. `coolify app restart $WEB` reloads runtime variables only and does not rebuild.

### When something goes wrong

- **Runtime logs:** `coolify app logs $WEB --lines 200`. For the worker, pass `--service worker`.
- **Stop a build in progress:** `coolify deploy cancel <deployment-uuid>`.
- **Roll back the app:** `coolify app rollback images $WEB` lists the previous builds, and `coolify app rollback run $WEB --commit <sha>` redeploys one. This does not undo database migrations, which is why migrations stay additive.
- **Sign-up or submit is locked by the bot check:** delete both `TURNSTILE_` variables and deploy again. The check turns itself off when the secret is missing. The usual cause is that the widget in Cloudflare does not list the site's domain.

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
