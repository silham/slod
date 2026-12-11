import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Actor } from "@/server/authz/policy";

/**
 * GitHub sign-in and account connection through the app's real auth config.
 * Only GitHub's HTTP endpoints and outgoing email are faked.
 */
const outbox = vi.hoisted(() => [] as { to: string; subject: string; text: string }[]);
vi.mock("@/server/lib/email", () => ({
  sendEmail: async (email: { to: string; subject: string; text: string }) => void outbox.push(email),
}));

// The auth config reads these when it is imported, so it is imported afterwards.
process.env.GITHUB_CLIENT_ID = "test-client";
process.env.GITHUB_CLIENT_SECRET = "test-secret";
process.env.BETTER_AUTH_URL ??= "http://localhost:3000";
process.env.BETTER_AUTH_SECRET ??= "integration-test-secret-0123456789abcdef";
const base = process.env.BETTER_AUTH_URL;

let auth: typeof import("@/server/auth/config").auth;
let db: typeof import("@/server/db").db;
let accounts: typeof import("@/server/modules/contributors/github");
let getContributorByUsername: typeof import("@/server/modules/catalogue/queries").getContributorByUsername;

const run = Date.now();
const domain = `github-${run}.test`;
const mail = (name: string) => `${name}@${domain}`;
const password = "a-long-test-password";

let github = { id: 0, login: "", email: "" };
let nextId = run % 1_000_000_000;
function githubUser(login: string, email: string) {
  github = { id: ++nextId, login, email };
}

const realFetch = globalThis.fetch;
const json = (body: unknown) => new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });

beforeAll(async () => {
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.includes("github.com/login/oauth/access_token")) return json({ access_token: "gho_plain_token", token_type: "bearer" });
    if (url.includes("api.github.com/user/emails")) return json([{ email: github.email, primary: true, verified: true }]);
    if (url.includes("api.github.com/user")) return json({ id: github.id, login: github.login, name: "Octo Cat", email: null });
    return realFetch(input, init);
  });
  ({ auth } = await import("@/server/auth/config"));
  ({ db } = await import("@/server/db"));
  accounts = await import("@/server/modules/contributors/github");
  ({ getContributorByUsername } = await import("@/server/modules/catalogue/queries"));
});

afterAll(async () => {
  vi.unstubAllGlobals();
  await db.user.deleteMany({ where: { email: { endsWith: `@${domain}` } } });
});

// A new client address for each request keeps the auth rate limiter out of the way.
let address = 0;
const headers = (cookie: string) => ({
  "content-type": "application/json",
  origin: base,
  cookie,
  "x-forwarded-for": `10.${Math.floor(++address / 250)}.${address % 250}.1`,
});
const cookies = (response: Response) =>
  response.headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .join("; ");
const post = (path: string, body: unknown, cookie = "") =>
  auth.handler(new Request(`${base}/api/auth${path}`, { method: "POST", headers: headers(cookie), body: JSON.stringify(body) }));

/** The session cookies the last GitHub callback set. */
let githubSession = "";

/** Runs a GitHub flow (sign-in, or connecting when `session` is given) and returns where it ends up. */
async function viaGithub(path: "/sign-in/social" | "/link-social", session = "") {
  const body = { provider: "github", callbackURL: "/dashboard", errorCallbackURL: "/dashboard/profile", disableRedirect: true };
  const start = await post(path, body, session);
  const { url } = (await start.json()) as { url: string };
  const state = new URL(url).searchParams.get("state");
  const back = await auth.handler(
    new Request(`${base}/api/auth/callback/github?code=x&state=${state}`, {
      headers: headers([session, cookies(start)].filter(Boolean).join("; ")),
    }),
  );
  githubSession = cookies(back);
  return back.headers.get("location");
}

async function signUp(name: string, { verified = true } = {}) {
  await post("/sign-up/email", { name, email: mail(name), password });
  if (verified) await db.user.update({ where: { email: mail(name) }, data: { emailVerified: true } });
}
const signIn = async (name: string) => cookies(await post("/sign-in/email", { email: mail(name), password }));

const request = (cookie = "") => new Headers({ cookie });
const isSignedIn = async (cookie: string) => Boolean(await auth.api.getSession({ headers: request(cookie) }));

const userBy = (name: string) =>
  db.user.findUniqueOrThrow({
    where: { email: mail(name) },
    include: { accounts: { where: { providerId: "github" } }, profile: true },
  });
const actorFor = async (name: string): Promise<Actor> => {
  const user = await userBy(name);
  return { userId: user.id, role: "contributor", emailVerified: user.emailVerified, banned: false };
};

describe("signing in with GitHub", () => {
  it("joins a verified account with the same email, storing the handle and an encrypted token", async () => {
    await signUp("same");
    githubUser("same-handle", mail("same"));
    expect(await viaGithub("/sign-in/social")).toBe("/dashboard");

    const [account] = (await userBy("same")).accounts;
    expect(account.providerUsername).toBe("same-handle");
    expect(account.accessToken).toBeTruthy();
    expect(account.accessToken).not.toContain("gho_plain_token");
    expect(outbox.filter((m) => m.to === mail("same") && m.subject.includes("GitHub"))).toHaveLength(1);

    // A renamed GitHub account is picked up at the next sign-in.
    github.login = "renamed-handle";
    await viaGithub("/sign-in/social");
    expect((await userBy("same")).accounts[0].providerUsername).toBe("renamed-handle");
  });

  it("does not join an account whose email is unverified", async () => {
    await signUp("unverified", { verified: false });
    githubUser("unverified-handle", mail("unverified"));
    expect(await viaGithub("/sign-in/social")).toContain("error=account_not_linked");
    expect((await userBy("unverified")).accounts).toHaveLength(0);
  });

  it("creates a separate account when the GitHub email is different", async () => {
    await signUp("work");
    githubUser("home-handle", mail("home"));
    expect(await viaGithub("/sign-in/social")).toBe("/dashboard");
    expect((await userBy("work")).accounts).toHaveLength(0);
    expect((await userBy("home")).accounts).toHaveLength(1);
  });
});

describe("connecting GitHub from a signed-in account", () => {
  it("accepts a different email, and refuses a GitHub account that is already in use", async () => {
    await signUp("owner");
    githubUser("owner-handle", mail("owner-personal"));
    expect(await viaGithub("/link-social", await signIn("owner"))).toBe("/dashboard");
    expect((await userBy("owner")).accounts[0].providerUsername).toBe("owner-handle");

    await signUp("intruder");
    expect(await viaGithub("/link-social", await signIn("intruder"))).toContain("error=account_already_linked_to_different_user");
    expect((await userBy("intruder")).accounts).toHaveLength(0);
  });

  it("shows the connected handle publicly in place of a typed one, until disconnected", async () => {
    await signUp("public");
    const { profile } = await userBy("public");
    await db.contributorProfile.update({ where: { id: profile!.id }, data: { githubUsername: "somebody-else" } });
    githubUser("really-mine", mail("public"));
    const session = await signIn("public");
    await viaGithub("/link-social", session);

    const shown = await getContributorByUsername(profile!.username);
    expect(shown?.connectedGithub).toBe("really-mine");
    expect(JSON.stringify(shown)).not.toMatch(/accessToken|gho_/);

    expect(await accounts.disconnectGithub(await actorFor("public"), request(session))).toEqual({ ok: true });
    const after = await getContributorByUsername(profile!.username);
    expect(after?.connectedGithub).toBeNull();
    expect(after?.githubUsername).toBe("somebody-else");
  });
});

describe("disconnecting", () => {
  it("removes only the actor's own connection", async () => {
    for (const name of ["mine", "theirs"]) {
      await signUp(name);
      githubUser(`${name}-handle`, mail(name));
      await viaGithub("/sign-in/social");
    }
    expect(await accounts.disconnectGithub(null, request())).toEqual({ ok: false });
    await accounts.disconnectGithub(await actorFor("mine"), request(await signIn("mine")));
    expect(await accounts.getOwnGithubAccount(await actorFor("mine"))).toBeNull();
    expect(await accounts.getOwnGithubAccount(await actorFor("theirs"))).toEqual({ username: "theirs-handle" });
  });

  it("signs out every other session, keeping the one that asked", async () => {
    await signUp("victim");
    const elsewhere = await signIn("victim");
    const current = await signIn("victim");
    githubUser("victim-handle", mail("victim"));
    await viaGithub("/sign-in/social");
    const viaGithubSession = githubSession;
    expect(await isSignedIn(viaGithubSession)).toBe(true);

    await accounts.disconnectGithub(await actorFor("victim"), request(current));
    expect(await isSignedIn(current)).toBe(true);
    expect(await isSignedIn(elsewhere)).toBe(false);
    expect(await isSignedIn(viaGithubSession)).toBe(false);
  });

  it("leaves a GitHub-only user able to sign in with an emailed link", async () => {
    githubUser("only-handle", mail("only"));
    await viaGithub("/sign-in/social");
    await accounts.disconnectGithub(await actorFor("only"), request(githubSession));
    expect(await db.account.count({ where: { userId: (await userBy("only")).id } })).toBe(0);

    await post("/sign-in/magic-link", { email: mail("only"), callbackURL: "/dashboard" });
    const link = outbox.findLast((m) => m.to === mail("only") && m.text.includes("magic-link"))!.text.match(/https?:\/\/\S+/)![0];
    const signedIn = await auth.handler(new Request(link, { headers: headers("") }));
    const session = await auth.api.getSession({ headers: new Headers({ cookie: cookies(signedIn) }) });
    expect(session?.user.email).toBe(mail("only"));
  });
});
