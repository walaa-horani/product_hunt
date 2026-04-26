/**
 * Centralized definitions for the two test users used across E2E specs.
 *
 * The `+clerk_test` suffix is special: on Clerk dev instances, addresses
 * matching this pattern bypass real email delivery and accept the fixed
 * verification code "424242". This is documented at
 * https://clerk.com/docs/testing/test-emails-and-phones.
 *
 * The Pro user must be subscribed to the "pro" plan in Clerk Billing as a
 * one-time setup (see e2e/README.md). Tests assume this is already done.
 */

export const TEST_PASSWORD = process.env.E2E_TEST_PASSWORD ?? "Sup3rSecret!E2E";

export type TestUser = {
  email: string;
  password: string;
  username: string;
  storageState: string;
};

export const FREE_USER: TestUser = {
  email: "e2e_free+clerk_test@example.com",
  password: TEST_PASSWORD,
  username: "e2efree",
  storageState: "e2e/.auth/free.json",
};

export const PRO_USER: TestUser = {
  email: "e2e_pro+clerk_test@example.com",
  password: TEST_PASSWORD,
  username: "e2epro",
  storageState: "e2e/.auth/pro.json",
};
