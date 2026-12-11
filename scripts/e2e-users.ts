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
import { E2E_GITHUB_USERNAME, E2E_PASSWORD, E2E_USERS } from "./e2e-user-list";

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
  // One linked GitHub account, as the OAuth flow would store it (without
  // tokens), for the connected state of the profile page. GitHub itself is
  // never called from the tests.
  const reviewer = await db.user.findUniqueOrThrow({
    where: { email: E2E_USERS.find((u) => u.key === "reviewer")!.email },
    select: { id: true },
  });
  await db.account.deleteMany({ where: { providerId: "github", user: { email: { in: E2E_USERS.map((u) => u.email) } } } });
  await db.account.create({
    data: { userId: reviewer.id, providerId: "github", accountId: "e2e-github-reviewer", providerUsername: E2E_GITHUB_USERNAME },
  });
  // Start every run clean: no submissions, no datasets they published, and no
  // audit rows (the per-day submit limit counts those). Files, inspections,
  // versions and distributions cascade.
  const emails = E2E_USERS.map((u) => u.email);
  const users = await db.user.findMany({ where: { email: { in: emails } }, select: { id: true } });
  const userIds = users.map((u) => u.id);
  const datasets = await db.dataset.findMany({ where: { contributor: { userId: { in: userIds } } }, select: { id: true } });
  const datasetIds = datasets.map((d) => d.id);
  await db.auditLog.deleteMany({ where: { OR: [{ actorId: { in: userIds } }, { entityId: { in: datasetIds } }] } });
  await db.dataset.deleteMany({ where: { id: { in: datasetIds } } });
  const { count } = await db.submission.deleteMany({ where: { submitterId: { in: userIds } } });
  if (count || datasetIds.length) console.info(`removed ${count} earlier e2e submissions and ${datasetIds.length} datasets`);
  console.info(`e2e users ready: ${E2E_USERS.map((u) => u.email).join(", ")}`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
