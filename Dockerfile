# Production image for the web app. See DEPLOY.md. The worker has its own image in worker/.
FROM node:22-slim

# openssl for the Prisma CLI, curl for the health check.
RUN apt-get update \
 && apt-get install -y --no-install-recommends openssl ca-certificates curl \
 && rm -rf /var/lib/apt/lists/*
RUN npm install -g pnpm@12.3.4

WORKDIR /app

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml prisma.config.ts ./
COPY prisma ./prisma
# The build needs dev dependencies, even if NODE_ENV=production is passed in as a build argument.
RUN NODE_ENV=development pnpm install --frozen-lockfile

COPY . .

# The build prerenders pages from the database, so it needs these three, and the schema and
# categories must be in place before it runs.
ARG DATABASE_URL
ARG DIRECT_DATABASE_URL
ARG NEXT_PUBLIC_SITE_URL
# Optional. These are also read while prerendering: the API documentation states the rate limit,
# and the sign-in pages decide which provider buttons to show. The sign-up page also needs the
# Turnstile site key (public); the secret key is runtime only.
ARG API_RATE_LIMIT_PER_MINUTE
ARG API_WRITE_RATE_LIMIT_PER_MINUTE
ARG GITHUB_CLIENT_ID
ARG GITHUB_CLIENT_SECRET
ARG GOOGLE_CLIENT_ID
ARG GOOGLE_CLIENT_SECRET
ARG TURNSTILE_SITE_KEY
# SEED_DEMO=false: production only ever gets the real categories, never demo records.
RUN pnpm db:deploy \
 && SEED_DEMO=false pnpm db:seed \
 && pnpm build

ENV NODE_ENV=production
RUN chown -R node:node /app/.next
USER node

EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s \
  CMD curl -fsS http://127.0.0.1:3000/robots.txt || exit 1
CMD ["node_modules/.bin/next", "start"]
