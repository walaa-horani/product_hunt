import { test, expect } from "@playwright/test";
import { FREE_USER, PRO_USER } from "./users";

/**
 * Plan-gated UI behaviour, exercised against the saved storage states
 * captured by auth.setup.ts. Each describe block locks itself to one
 * user via test.use() so tests inside it inherit that auth context.
 *
 * The two pieces of state we lean on:
 *   - Clerk's `auth().has({ plan: "pro" })` — drives the server-side
 *     redirect on /analytics.
 *   - Convex `subscriptions.getMyStatus` — drives the client-side header
 *     swap (Upgrade vs Analytics) and any in-tree Pro badges.
 */

test.describe("Free user", () => {
  test.use({ storageState: FREE_USER.storageState });

  test("header shows Upgrade button", async ({ page }) => {
    await page.goto("/");
    await expect(
      page.getByRole("link", { name: /upgrade/i }),
    ).toBeVisible();
    // And specifically does NOT show the Analytics link.
    await expect(page.getByRole("link", { name: /analytics/i })).toHaveCount(
      0,
    );
  });

  test("/analytics redirects to /pricing", async ({ page }) => {
    await page.goto("/analytics");
    // Server-side redirect from analytics/page.tsx — final URL should be
    // /pricing. We allow a brief settle window in case the redirect
    // chains through Clerk first.
    await expect(page).toHaveURL(/\/pricing/, { timeout: 10_000 });
    // And the Analytics dashboard heading should not be in the DOM.
    await expect(
      page.getByRole("heading", { name: /^analytics$/i }),
    ).toHaveCount(0);
  });

  test("home page does not show Pro badge for the free viewer", async ({
    page,
  }) => {
    await page.goto("/");
    // The Pro badge has the literal text "Pro" inside an inline span.
    // We don't assert zero across the whole page (other users on the
    // leaderboard might be Pro), only that the viewer's own header area
    // doesn't render one. The header is the topmost <header>.
    const header = page.locator("header").first();
    await expect(header.getByText(/^pro$/i)).toHaveCount(0);
  });
});

test.describe("Pro user", () => {
  test.use({ storageState: PRO_USER.storageState });

  test("header shows Analytics button instead of Upgrade", async ({ page }) => {
    await page.goto("/");
    await expect(
      page.getByRole("link", { name: /analytics/i }),
    ).toBeVisible();
    await expect(page.getByRole("link", { name: /upgrade/i })).toHaveCount(0);
  });

  test("/analytics renders the dashboard", async ({ page }) => {
    await page.goto("/analytics");
    // Heading from app/analytics/page.tsx
    await expect(
      page.getByRole("heading", { name: /^analytics$/i }),
    ).toBeVisible();
    // We don't assert on rows because the Pro user may not have launched
    // any products yet. We DO assert the empty state OR the totals grid
    // is present — both are valid signals the dashboard rendered.
    const emptyState = page.getByText(/no launches to measure/i);
    const totalsGrid = page.getByText(/total views/i);
    await expect(emptyState.or(totalsGrid).first()).toBeVisible();
  });

  test("Pro badge renders on the user's own profile", async ({ page }) => {
    await page.goto(`/u/${PRO_USER.username}`);
    // ProBadge renders the literal text "Pro" with sparkles icon, in a
    // pill near the display name. There can be more than one (hero +
    // subtitle) — we only assert at least one is present.
    await expect(page.getByText(/^pro$/i).first()).toBeVisible();
  });
});
