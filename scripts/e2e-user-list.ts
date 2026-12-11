/** Accounts used by the e2e suite. Shared by scripts/e2e-users.ts and tests/e2e. */
export const E2E_PASSWORD = "e2e-password-not-secret";
/** The GitHub username seeded on the reviewer account. */
export const E2E_GITHUB_USERNAME = "e2e-seeded-handle";
export const E2E_USERS = [
  { key: "contributor", email: "e2e-contributor@example.test", name: "E2E Contributor", role: "contributor" },
  { key: "other", email: "e2e-other@example.test", name: "E2E Other Contributor", role: "contributor" },
  { key: "reviewer", email: "e2e-reviewer@example.test", name: "E2E Reviewer", role: "reviewer" },
  { key: "editor", email: "e2e-editor@example.test", name: "E2E Editor", role: "editor" },
  { key: "admin", email: "e2e-admin@example.test", name: "E2E Admin", role: "admin" },
] as const;
export type E2EUserKey = (typeof E2E_USERS)[number]["key"];
