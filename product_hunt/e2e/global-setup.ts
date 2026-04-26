import { config as loadEnv } from "dotenv";
import { clerkSetup } from "@clerk/testing/playwright";
import { createClerkClient } from "@clerk/backend";
import { FREE_USER, PRO_USER, type TestUser } from "./users";

/**
 * Runs once in Playwright's main process before any worker spawns.
 * Two responsibilities:
 *
 *   1. clerkSetup() — fetches the Clerk Frontend API URL for our dev
 *      instance and writes it to process.env. This env var is what
 *      setupClerkTestingToken() reads to bypass bot protection. Putting
 *      this in a regular test instead is fragile: in UI mode Playwright
 *      may re-run individual tests in fresh workers that never ran the
 *      setup task, and you get "Clerk Frontend API URL is required".
 *      globalSetup runs before workers spawn, so the env propagates.
 *
 *   2. Provision the two test users via Clerk's Backend API. Idempotent:
 *      a getUserList check prevents recreating an existing user, which
 *      matters because PRO_USER has a real Clerk Billing subscription
 *      attached and recreating it would orphan the subscription.
 *
 * Workers inherit process.env at spawn, so anything we set here is
 * visible everywhere. .env.local is loaded explicitly because Playwright
 * doesn't load Next.js-style env files by default.
 */
async function globalSetup() {
  loadEnv({ path: ".env.local" });
  loadEnv({ path: ".env" });

  await clerkSetup();

  if (!process.env.CLERK_SECRET_KEY) {
    throw new Error(
      "CLERK_SECRET_KEY missing — needed to provision e2e test users via the Clerk Backend API. Add it to .env.local.",
    );
  }
  const clerkClient = createClerkClient({
    secretKey: process.env.CLERK_SECRET_KEY,
  });
  await ensureUser(clerkClient, FREE_USER);
  await ensureUser(clerkClient, PRO_USER);
}

async function ensureUser(
  clerkClient: ReturnType<typeof createClerkClient>,
  user: TestUser,
) {
  const existing = await clerkClient.users.getUserList({
    emailAddress: [user.email],
  });
  if (existing.totalCount > 0) return;
  await clerkClient.users.createUser({
    emailAddress: [user.email],
    password: user.password,
    username: user.username,
    skipPasswordChecks: true,
    skipPasswordRequirement: false,
  });
}

export default globalSetup;
