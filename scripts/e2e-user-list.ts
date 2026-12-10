/** Accounts used by the e2e suite. Shared by scripts/e2e-users.ts and tests/e2e. */
export const E2E_PASSWORD = "e2e-password-not-secret";
export const E2E_USERS = [
  { key: "contributor", email: "e2e-contributor@example.test", name: "E2E Contributor", role: "contributor" },
  { key: "other", email: "e2e-other@example.test", name: "E2E Other Contributor", role: "contributor" },
] as const;
export type E2EUserKey = (typeof E2E_USERS)[number]["key"];
