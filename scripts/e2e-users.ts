/**
 * Creates the verified accounts the e2e suite signs in as, and removes
 * submissions left by earlier runs.
 *
 * Accounts go through Better Auth's real sign-up path (password hashing,
 * contributor-profile hook), then are marked verified directly, standing in
 * for the emailed link. Never runs against production.
 *
 *   pnpm e2e:users   (tsx --conditions=react-server scripts/e2e-users.ts)
 */
import "dotenv/config";
import { auth } from "@/server/auth/config";
import { db } from "@/server/db";
import { E2E_PASSWORD, E2E_USERS } from "./e2e-user-list";

function assertSafeTarget() {
  if (process.env.NODE_ENV === "production") throw new Error("Refusing to create test users with NODE_ENV=production.");
  const url = new URL(process.env.DATABASE_URL ?? "");
  if (!["localhost", "127.0.0.1", "postgres"].includes(url.hostname)) {
    throw new Error(`Refusing to create test users on non-local database host "${url.hostname}".`);
  }
}

async function main() {
  assertSafeTarget();
  for (const u of E2E_USERS) {
    const existing = await db.user.findUnique({ where: { email: u.email }, select: { id: true } });
    if (!existing) {
      await auth.api.signUpEmail({ body: { email: u.email, password: E2E_PASSWORD, name: u.name } });
    }
    await db.user.update({ where: { email: u.email }, data: { emailVerified: true, role: u.role, banned: false } });
  }
  // Start every run from no submissions, so the per-day submission limit is
  // not used up by earlier runs (files and inspections cascade).
  const { count } = await db.submission.deleteMany({
    where: { submitter: { email: { in: E2E_USERS.map((u) => u.email) } } },
  });
  if (count) console.info(`removed ${count} earlier e2e submissions`);
  console.info(`e2e users ready: ${E2E_USERS.map((u) => u.email).join(", ")}`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
