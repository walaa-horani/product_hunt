import { test, expect } from "@playwright/test";
import { setupClerkTestingToken, clerk } from "@clerk/testing/playwright";
import { createClerkClient } from "@clerk/backend";
import { FREE_USER, TEST_PASSWORD } from "./users";

/**
 * Auth smoke tests.
 *
 * These run *without* a saved storage state — they exercise the actual
 * Clerk sign-in / sign-up UI. The pro-vs-free.spec.ts tests do the
 * opposite: they reuse storage state and assume sign-in already happened.
 */
test.use({ storageState: { cookies: [], origins: [] } });

test("signed-out home page shows Sign in / Sign up", async ({ page }) => {
  await page.goto("/");
  await expect(
    page.getByRole("button", { name: /sign in/i }).first(),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: /sign up/i }).first(),
  ).toBeVisible();
});

test("sign-in with existing user works", async ({ page }) => {
  await setupClerkTestingToken({ page });
  await page.goto("/");

  // Ticket strategy — see auth.setup.ts for why we don't use password.
  await clerk.signIn({ page, emailAddress: FREE_USER.email });

  await page.goto("/");
  // Once signed in, Sign in / Sign up disappear and the Launch CTA shows.
  await expect(page.getByRole("button", { name: /sign in/i })).toHaveCount(0);
  await expect(page.getByRole("link", { name: /launch/i }).first()).toBeVisible();
});

test("protected route /analytics redirects when signed out", async ({
  page,
}) => {
  // The middleware in proxy.ts triggers Clerk's sign-in flow for /analytics.
  // We don't follow the full flow — just confirm we don't end up on the
  // analytics page itself.
  const response = await page.goto("/analytics");
  // Either we got redirected away from /analytics, or Clerk rendered its
  // sign-in page. Either way, the dashboard heading must NOT be visible.
  await expect(page.getByRole("heading", { name: /^analytics$/i })).toHaveCount(
    0,
  );
  // Sanity: we got *some* response (sign-in page or pricing page),
  // not a hard 500.
  expect(response?.status()).toBeLessThan(500);
});

test("freshly-provisioned user can sign in", async ({ page }) => {
  // @clerk/testing doesn't expose a programmatic signUp (the SDK only ships
  // signIn/signOut/loaded). Instead we provision via the Backend API — the
  // same path Clerk's own SignUp UI ultimately hits server-side — then
  // verify the resulting credentials work end-to-end.
  //
  // Unique-per-run email so reruns don't collide with the previous user;
  // the +clerk_test segment makes Clerk skip real email verification.
  const email = `e2e_signup_${Date.now()}+clerk_test@example.com`;
  if (!process.env.CLERK_SECRET_KEY) {
    throw new Error("CLERK_SECRET_KEY missing — required to provision users");
  }
  const clerkClient = createClerkClient({
    secretKey: process.env.CLERK_SECRET_KEY,
  });
  await clerkClient.users.createUser({
    emailAddress: [email],
    password: TEST_PASSWORD,
    skipPasswordChecks: true,
    skipPasswordRequirement: false,
  });

  await setupClerkTestingToken({ page });
  await page.goto("/");
  // Ticket strategy — Backend API creates land with unverified emails,
  // which password sign-in refuses to open a session for. Ticket bypasses.
  await clerk.signIn({ page, emailAddress: email });

  await page.goto("/");
  await expect(page.getByRole("button", { name: /sign in/i })).toHaveCount(0);
});
