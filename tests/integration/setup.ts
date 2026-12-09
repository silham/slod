import "dotenv/config";
import { vi } from "vitest";

// Next's cache APIs only work inside the Next runtime; data functions are
// tested directly, so they become no-ops here.
vi.mock("next/cache", () => ({
  cacheLife: () => {},
  cacheTag: () => {},
  revalidateTag: () => {},
  updateTag: () => {},
}));

if (!process.env.DATABASE_URL) {
  throw new Error("Integration tests need DATABASE_URL (see .env.example) and a database seeded with SEED_DEMO=true.");
}
