import { defineConfig, devices } from "@playwright/test";
import { config as loadEnv } from "dotenv";

// Load Next-style env files so CLERK_SECRET_KEY etc. are available to the
// auth.setup.ts global step. .env.local wins, .env is fallback.
loadEnv({ path: ".env.local" });
loadEnv({ path: ".env" });

const PORT = 3000;
const baseURL = `http://localhost:${PORT}`;

/**
 * E2E config. Two projects:
 *   - `setup` — runs auth.setup.ts once, signs in our two test users
 *     (`e2e_free+clerk_test@…` and `e2e_pro+clerk_test@…`) and writes
 *     their storage state to e2e/.auth/*.json.
 *   - `chromium` — actual tests, depends on `setup`. Tests pick a saved
 *     storage state via `test.use({ storageState })`.
 *
 * `webServer` reuses an existing dev server when one is running locally
 * (the `pnpm dev` command starts both Convex and Next together). In CI,
 * Playwright owns the server lifecycle.
 */
export default defineConfig({
  testDir: "./e2e",
  // Runs once in the main process before any worker spawns. Calls
  // clerkSetup() (whose env var side-effects propagate to workers) and
  // provisions the test users idempotently.
  globalSetup: "./e2e/global-setup.ts",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  // Cap parallelism: Clerk's test FAPI rate-limits aggressive bursts and
  // the dev server (Next + Convex) doesn't love 6 cold parallel pages on
  // first compile. Two workers is a good balance — fast enough, stable.
  workers: process.env.CI ? 1 : 2,
  reporter: process.env.CI ? "github" : "list",
  timeout: 60_000,
  expect: { timeout: 10_000 },
  use: {
    baseURL,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    video: "retain-on-failure",
  },
  projects: [
    {
      name: "setup",
      testMatch: /.*\.setup\.ts/,
    },
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
      dependencies: ["setup"],
    },
  ],
  webServer: {
    command: "pnpm dev",
    url: baseURL,
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
    stdout: "ignore",
    stderr: "pipe",
  },
});
