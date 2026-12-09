import "dotenv/config";
import { defineConfig } from "prisma/config";

// Migrations run over the direct (non-pooled) connection; on Neon the pooled
// URL does not support the session features `migrate` needs.
// SHADOW_DATABASE_URL is only needed for `prisma migrate diff --from-migrations`
// (the CI drift check) and on hosts where Prisma cannot create a shadow DB.
export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
    seed: "tsx prisma/seed.ts",
  },
  datasource: {
    url: process.env["DIRECT_DATABASE_URL"] ?? process.env["DATABASE_URL"],
    shadowDatabaseUrl: process.env["SHADOW_DATABASE_URL"] || undefined,
  },
});
