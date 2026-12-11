import "server-only";
import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { nextCookies } from "better-auth/next-js";
import { admin, magicLink } from "better-auth/plugins";
import { createAccessControl } from "better-auth/plugins/access";
import { revalidateTag } from "next/cache";
import { db } from "@/server/db";
import { sendEmail } from "@/server/lib/email";
import { CATALOGUE_TAG } from "@/server/modules/catalogue/queries";
import { RESERVED_USERNAMES, usernameCandidate } from "./usernames";

/**
 * Admin plugin is used for its schema (role/ban fields) and ban enforcement
 * only. No role is granted any admin-plugin endpoint permission: role changes
 * and bans go through SLOD's own audited server actions, which apply the
 * policy in src/server/authz (e.g. only super admins may grant admin roles).
 */
const ac = createAccessControl({ user: [], session: [] } as const);
const noAdminEndpoints = ac.newRole({ user: [], session: [] });
const roles = {
  contributor: noAdminEndpoints,
  reviewer: noAdminEndpoints,
  editor: noAdminEndpoints,
  admin: noAdminEndpoints,
  super_admin: noAdminEndpoints,
};

function superAdminEmails(): Set<string> {
  return new Set(
    (process.env.SUPER_ADMIN_EMAILS ?? "")
      .split(",")
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean),
  );
}

/** Promote bootstrap super admins — only once their email is verified. */
async function promoteIfBootstrapAdmin(user: { id: string; email: string; emailVerified: boolean }) {
  if (!user.emailVerified) return;
  if (!superAdminEmails().has(user.email.toLowerCase())) return;
  await db.$transaction(async (tx) => {
    const current = await tx.user.findUnique({ where: { id: user.id }, select: { role: true } });
    if (!current || current.role === "super_admin") return;
    await tx.user.update({ where: { id: user.id }, data: { role: "super_admin" } });
    await tx.auditLog.create({
      data: {
        actorId: null,
        action: "user.role_change",
        entityType: "user",
        entityId: user.id,
        before: { role: current.role },
        after: { role: "super_admin" },
        metadata: { reason: "SUPER_ADMIN_EMAILS bootstrap" },
      },
    });
  });
}

async function ensureContributorProfile(user: { id: string; name: string; email: string }) {
  const existing = await db.contributorProfile.findUnique({ where: { userId: user.id } });
  if (existing) return;
  const base = usernameCandidate(user.name || user.email);
  for (let attempt = 0; attempt < 20; attempt++) {
    const candidate = attempt === 0 && !RESERVED_USERNAMES.has(base) ? base : `${base}-${Math.random().toString(36).slice(2, 6)}`;
    try {
      await db.contributorProfile.create({
        data: { userId: user.id, username: candidate, displayName: user.name || candidate },
      });
      return;
    } catch (err) {
      if ((err as { code?: string }).code !== "P2002") throw err;
    }
  }
  throw new Error("Could not allocate a unique username");
}

/**
 * Public contributor pages show the connected GitHub username and are cached.
 * Accounts can also be written outside a Next.js request (scripts, tests),
 * where there is no cache to expire.
 */
function expireContributorPages() {
  try {
    revalidateTag(CATALOGUE_TAG, { expire: 0 });
  } catch {
    // Outside a request: the cached pages expire on their own.
  }
}

/**
 * Tell the owner that a new way into their account exists. This matters because
 * a signed-in user may connect a GitHub account with a different email. A
 * failed email must not undo or fail the connection.
 */
async function notifyGithubConnected(userId: string, username: string | null) {
  try {
    const user = await db.user.findUnique({ where: { id: userId }, select: { email: true } });
    if (!user) return;
    const account = username ? `The GitHub account @${username}` : "A GitHub account";
    await sendEmail({
      to: user.email,
      subject: "GitHub was connected to your SLOD account",
      text: `${account} can now be used to sign in to your SLOD account.\n\nIf you did not do this, sign in with an emailed link, then disconnect GitHub under Dashboard → Profile. That also signs out every other device.`,
    });
  } catch (err) {
    console.error("[auth] could not send the GitHub connection notice", err);
  }
}

const socialProviders = {
  ...(process.env.GITHUB_CLIENT_ID && process.env.GITHUB_CLIENT_SECRET
    ? {
        github: {
          clientId: process.env.GITHUB_CLIENT_ID,
          clientSecret: process.env.GITHUB_CLIENT_SECRET,
          // Keep the GitHub handle on the account row. `getAccountFields` only
          // receives the mapped user, so the handle is carried through it.
          mapProfileToUser: (profile: { login: string }) => ({ githubLogin: profile.login }),
          getAccountFields: (_tokens: unknown, user: object) => ({ providerUsername: (user as { githubLogin?: string }).githubLogin }),
        },
      }
    : {}),
  ...(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET
    ? { google: { clientId: process.env.GOOGLE_CLIENT_ID, clientSecret: process.env.GOOGLE_CLIENT_SECRET } }
    : {}),
};

export const auth = betterAuth({
  appName: "SLOD",
  baseURL: process.env.BETTER_AUTH_URL ?? process.env.NEXT_PUBLIC_SITE_URL,
  secret: process.env.BETTER_AUTH_SECRET,
  database: prismaAdapter(db, { provider: "postgresql" }),
  advanced: {
    database: { generateId: "uuid" },
    useSecureCookies: process.env.NODE_ENV === "production",
  },
  emailAndPassword: {
    enabled: true,
    requireEmailVerification: true,
    minPasswordLength: 10,
    maxPasswordLength: 128,
    sendResetPassword: async ({ user, url }) => {
      await sendEmail({
        to: user.email,
        subject: "Reset your SLOD password",
        text: `A password reset was requested for your SLOD account.\n\nReset it here: ${url}\n\nIf you did not request this, ignore this email.`,
      });
    },
  },
  emailVerification: {
    sendOnSignUp: true,
    // An unverified user who tries to sign in gets a fresh link.
    sendOnSignIn: true,
    autoSignInAfterVerification: true,
    sendVerificationEmail: async ({ user, url }) => {
      await sendEmail({
        to: user.email,
        subject: "Verify your email for SLOD",
        text: `Welcome to SLOD — the Sri Lanka Open Data Directory.\n\nVerify your email address: ${url}\n\nIf you did not create an account, ignore this email.`,
      });
    },
  },
  socialProviders,
  account: {
    // OAuth tokens are encrypted at rest with BETTER_AUTH_SECRET.
    encryptOAuthTokens: true,
    additionalFields: {
      providerUsername: { type: "string", required: false },
    },
    accountLinking: {
      // Applies to a signed-in user connecting an account. Linking during sign-in
      // still needs the same email, verified on both sides.
      allowDifferentEmails: true,
      // No lock-out risk: every account can sign in with an emailed link.
      allowUnlinkingAll: true,
    },
  },
  // Sign-in failures that cannot return to the page that started them.
  onAPIError: { errorURL: "/sign-in" },
  session: {
    expiresIn: 60 * 60 * 24 * 14, // 14 days
    updateAge: 60 * 60 * 24, // refresh daily
  },
  rateLimit: {
    enabled: true,
    window: 60,
    max: 30,
    // Every page view asks for the session (the header renders client-side), so the
    // read is allowed far more often than sign-in and other writes; a shared
    // office or campus IP would otherwise look signed out after a few pages.
    customRules: { "/get-session": { window: 60, max: 600 } },
  },
  databaseHooks: {
    account: {
      create: {
        after: async (account) => {
          if (account.providerId !== "github") return;
          expireContributorPages();
          await notifyGithubConnected(account.userId, (account as { providerUsername?: string | null }).providerUsername ?? null);
        },
      },
      delete: {
        after: async (account) => {
          if (account.providerId === "github") expireContributorPages();
        },
      },
    },
    user: {
      create: {
        after: async (user) => {
          await ensureContributorProfile(user);
          await promoteIfBootstrapAdmin(user);
        },
      },
      update: {
        after: async (user) => {
          await promoteIfBootstrapAdmin(user);
        },
      },
    },
  },
  plugins: [
    admin({
      ac,
      roles,
      defaultRole: "contributor",
      adminRoles: ["admin", "super_admin"],
    }),
    magicLink({
      expiresIn: 60 * 15,
      sendMagicLink: async ({ email, url }) => {
        await sendEmail({
          to: email,
          subject: "Your SLOD sign-in link",
          text: `Sign in to SLOD: ${url}\n\nThis link expires in 15 minutes. If you did not request it, ignore this email.`,
        });
      },
    }),
    // Must be last: lets server actions set auth cookies.
    nextCookies(),
  ],
});

export type AuthSession = typeof auth.$Infer.Session;
