import { test as setup, expect } from "@playwright/test";
import { setupClerkTestingToken, clerk } from "@clerk/testing/playwright";
import fs from "node:fs";
import path from "node:path";
import { FREE_USER, PRO_USER, type TestUser } from "./users";

/**
 * Storage-state captures for the two test users.
 *
 * Pre-conditions handled by Playwright globalSetup (e2e/global-setup.ts):
 *   - clerkSetup() has run and CLERK_FRONTEND_API_URL is in env.
 *   - Both test users exist in our Clerk dev instance.
 *
 * What this file does: signs each user in (programmatically, via the
 * @clerk/testing helpers) and persists their cookies + localStorage to
 * e2e/.auth/{free,pro}.json. Specs then mount that state via test.use()
 * and skip the sign-in flow entirely — orders of magnitude faster than
 * UI sign-in per test.
 */

setup.beforeAll(async () => {
  // .auth/ is gitignored; we create it on demand so a fresh checkout works.
  fs.mkdirSync(path.join("e2e", ".auth"), { recursive: true });
});

setup("authenticate free user", async ({ page }) => {
  await signInAndSave(page, FREE_USER);
});

setup("authenticate pro user", async ({ page }) => {
  await signInAndSave(page, PRO_USER);
});

async function signInAndSave(
  page: import("@playwright/test").Page,
  user: TestUser,
) {
  await setupClerkTestingToken({ page });
  // Land on the home page so Clerk's frontend SDK is bootstrapped before
  // we drive sign-in. Without this, clerk.signIn() fires before the SDK
  // has loaded and you get a "Clerk not loaded" error.
  await page.goto("/");

  // Ticket strategy (not password): @clerk/testing mints a backend sign-in
  // token from the email and uses Clerk's "ticket" flow to open a session.
  // Necessary because users provisioned via the Backend API land with an
  // unverified primary email, and password sign-in won't open a session
  // for an unverified email — silently no-ops and you save useless state.
  await clerk.signIn({ page, emailAddress: user.email });

  // Force a navigation so cookies are written for the app domain.
  await page.goto("/");
  // Header swaps Sign in/Sign up for the Clerk UserButton when signed in.
  // If this expect fails, sign-in didn't take and we'd save a useless state.
  await expect(page.getByRole("button", { name: /sign in/i })).toHaveCount(0);

  await page.context().storageState({ path: user.storageState });
}
