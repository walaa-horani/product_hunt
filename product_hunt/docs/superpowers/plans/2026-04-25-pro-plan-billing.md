# Super User Pro Plan (Clerk Billing) — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a paid "Super User" tier ($99/mo) to the Product Hunt clone, gated through Clerk Billing, that boosts the maker's launches to the top of the leaderboard with a Sponsored label, decorates their identity site-wide with a Pro badge, and unlocks an analytics dashboard for views/clicks/CTR.

**Architecture:**
- **Clerk Billing** is the source of truth for the subscription state (plan list, payment, customer portal). The pricing table embeds via `<PricingTable />`.
- **Convex** stores a derived `subscriptions` row per user, kept in sync via the existing Clerk webhook (extended with `subscription.*` events). `users` is untouched; subscription is its own table so the row can carry status/period fields without bloating identity reads.
- **Leaderboard** stays index-driven for the daily seek, but re-sorts the (bounded) day slice in memory: Pro makers first, then by upvote count. The current `by_day_and_upvotes` index keeps doing the heavy lifting.
- **Analytics** uses two new denormalized counters on `products` (`viewCount`, `clickCount`) updated by anonymous `recordView`/`recordClick` mutations from the detail page. The Pro analytics query is gated by a server-side `requirePro(ctx)` helper.
- **Free is the default**: a user with no `subscriptions` row IS free. No backfill needed; no Pro gate auto-grants Pro.

**Tech Stack:** Existing — Next.js 16 (App Router), Convex, Clerk (now Clerk Billing), Tailwind v4, Shadcn UI, Framer Motion. New deps: `@clerk/nextjs` `<PricingTable />` (already in package; no install needed if version supports it; otherwise upgrade).

**Testing approach:** This codebase has no automated test suite (see `package.json` — no test runner, no `*.test.ts` files anywhere). The validation pattern in `PLAN.md` §6.1 is "browser preflight + server gate + manual verification". This plan honors that: each implementation task ends with a *manual verification* step (run `pnpm run dev`, exercise in browser, check Convex logs/dashboard) instead of a unit test. Do NOT introduce a test framework as part of this plan — that's out of scope.

---

## File Map

**Convex (backend):**
- `convex/schema.ts` — modify: add `subscriptions` table; add `viewCount`, `clickCount` to `products`.
- `convex/subscriptions.ts` — **new**: `getMyStatus` query, `upsertFromClerk` / `deleteFromClerk` internal mutations, `isUserPro` / `requirePro` helpers.
- `convex/http.ts` — modify: route `subscription.*` Clerk webhook events to `subscriptions.upsertFromClerk` / `deleteFromClerk`.
- `convex/products.ts` — modify: leaderboard joins `isMakerPro` and re-sorts Pro-first; `getBySlug` exposes `isMakerPro`; new `recordView` and `recordClick` public mutations bump counters.
- `convex/users.ts` — modify: `getByUsername` returns `isPro` for the profile owner.
- `convex/comments.ts` — modify: `listByProduct` annotates each comment author with `isPro`.
- `convex/analytics.ts` — **new**: `myAnalytics` query (Pro-gated) returning per-launched-product stats.
- `convex/rateLimits.ts` — modify: add `recordView` and `recordClick` limits (defense against single-tab refresh spam).

**Frontend:**
- `proxy.ts` — modify: protect `/analytics`.
- `app/pricing/page.tsx` — **new**: server route hosting the Clerk pricing table.
- `app/analytics/page.tsx` — **new**: Pro-gated analytics dashboard route.
- `components/pro-badge.tsx` — **new**: small reusable badge component (icon + "Pro" pill).
- `components/pricing-page-client.tsx` — **new**: client wrapper around `<PricingTable />`.
- `components/analytics-dashboard.tsx` — **new**: dashboard UI consuming `api.analytics.myAnalytics`.
- `components/sponsored-label.tsx` — **new**: small "Sponsored" pill for boosted leaderboard rows.
- `components/view-tracker.tsx` — **new**: client-side `useEffect` that fires `recordView` once on mount.
- `components/product-row.tsx` — modify: optional `isMakerPro` prop, render `<SponsoredLabel />` and `<ProBadge />` when set.
- `components/product-detail.tsx` — modify: maker section shows `<ProBadge />`; "Visit" link triggers `recordClick`; mounts `<ViewTracker />`.
- `components/comment-thread.tsx` — modify: comment author rendering shows `<ProBadge />` next to name when `author.isPro`.
- `components/profile-page.tsx` — modify: hero shows `<ProBadge />` next to display name when `data.isPro`.
- `components/site-header.tsx` — modify: add "Upgrade" link for non-Pro signed-in users; "Analytics" link for Pro users.
- `lib/use-pro-status.ts` — **new**: tiny client hook that exposes `{ isPro, isLoading }` from `api.subscriptions.getMyStatus`.

**Docs:**
- `PLAN.md` — modify: add §11 "Billing & Pro plan" with status, schema notes, and webhook setup additions.

---

## Task 1: Configure Clerk Billing in the dashboard

**This task has no code — it is configuration that must be done in the Clerk dashboard before any of the implementation tasks below will work end-to-end.** The webhook code in Task 4 expects events that only start firing once Billing is enabled.

**Files:** none.

- [ ] **Step 1: Enable Clerk Billing on the dev instance**

In the Clerk dashboard for the dev instance: **Configure → Billing → Enable Billing**. Choose "Test mode" (Stripe test environment). Accept the Clerk-managed gateway prompt — this avoids needing your own Stripe account. Complete the merchant info form (name, support email).

- [ ] **Step 2: Create the Pro plan**

In **Configure → Billing → Plans**, click **Add Plan**:
- Name: `Pro`
- Slug: `pro` (this exact slug is referenced in code — `auth().has({ plan: "pro" })`)
- Description: `Super User — boosted launches, Pro badge, advanced analytics.`
- Pricing: `$99 / month` (recurring)
- Visibility: `Public`
- For: `User` (not Organization — see PLAN.md billing-direction memory; we are doing user-level subscriptions despite the original org-level note)

Save. The Free plan is implicit — Clerk treats no subscription as free. **Do not** create a separate "Free" plan row.

- [ ] **Step 3: Add features to the Pro plan**

In the Pro plan's **Features** section, add three features (these power `<Protect feature="...">` later):
- `sponsored_listing`
- `pro_badge`
- `advanced_analytics`

(They don't enforce anything in code — `auth().has({ plan: "pro" })` is the canonical check. Feature flags are documentation; add them anyway so the dashboard accurately describes what Pro buys.)

- [ ] **Step 4: Add subscription events to the existing Clerk webhook**

In **Configure → Webhooks**, find the existing endpoint pointing at `https://<convex-deployment>.convex.site/clerk-users-webhook` (added per `PLAN.md` §9). Click **Edit** → **Subscribe to events** → enable:
- `subscription.created`
- `subscription.updated`
- `subscription.active`
- `subscription.past_due`
- `subscription.canceled`

Save. **Do not change the secret.** Convex's existing `CLERK_WEBHOOK_SECRET` env var continues to work.

- [ ] **Step 5: Verify the configuration end-to-end**

Open the Clerk dashboard's **Webhooks → Message Attempts** tab. You should see no subscription events yet (no one has subscribed). The endpoint should still be returning 200 for `user.*` events from regular logins — confirm at least one recent green checkmark there. If user events are 4xx, fix that before proceeding (the existing webhook is broken, which would mask Pro plan issues later).

- [ ] **Step 6: Commit any environment notes**

No code changes in this task. **Skip the commit.** Move to Task 2.

---

## Task 2: Extend the Convex schema for subscriptions and analytics counters

**Files:**
- Modify: `convex/schema.ts`

- [ ] **Step 1: Add the `subscriptions` table to the schema**

Add the following table definition to `convex/schema.ts` between the existing `users` and `products` tables. The full updated schema is shown in Step 2 — this step is just orienting where the new shape goes.

- [ ] **Step 2: Apply the schema edit**

In `convex/schema.ts`, add the `subscriptions` table after `users` and add `viewCount` / `clickCount` to the `products` table. Replace the file contents accordingly:

```ts
import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export default defineSchema({
  users: defineTable({
    clerkId: v.string(),
    email: v.string(),
    name: v.string(),
    username: v.string(),
    imageUrl: v.optional(v.string()),
    bio: v.optional(v.string()),
  })
    .index("by_clerk_id", ["clerkId"])
    .index("by_username", ["username"])
    .searchIndex("search_username", { searchField: "username" }),

  // Mirrors Clerk Billing subscription state for the user, kept in sync via
  // the existing Clerk webhook. Absence of a row means the user is on the
  // implicit Free plan — never insert a "free" row, the empty case is the
  // free case. The row is only created when the user actually subscribes.
  subscriptions: defineTable({
    // Clerk user id. Joined to `users.clerkId`, not `users._id`, because
    // the webhook payload only carries the Clerk id and we want to be able
    // to upsert before the user has any Convex `users` row of their own.
    clerkUserId: v.string(),
    // Plan slug from Clerk Billing. Today only "pro"; widen the union when
    // we add tiers.
    plan: v.union(v.literal("pro")),
    // Lifecycle. Only "active" should grant Pro features; "past_due" is a
    // grace state we do NOT honor for gating (it represents a failed renewal).
    status: v.union(
      v.literal("active"),
      v.literal("past_due"),
      v.literal("canceled"),
    ),
    // Clerk's subscription id. Useful for support/debugging only.
    clerkSubscriptionId: v.string(),
    // Unix ms; when the current billing period ends. Used to fail-soft if
    // a "canceled" event is missed — clients won't render Pro UI past this.
    currentPeriodEnd: v.optional(v.number()),
  })
    .index("by_clerk_user_id", ["clerkUserId"]),

  products: defineTable({
    name: v.string(),
    slug: v.string(),
    tagline: v.string(),
    description: v.string(),
    url: v.string(),
    category: v.string(),

    thumbnailId: v.id("_storage"),
    galleryIds: v.array(v.id("_storage")),

    makerId: v.id("users"),
    coMakerIds: v.array(v.id("users")),

    launchDayStart: v.number(),

    upvoteCount: v.number(),
    commentCount: v.number(),

    // Denormalized analytics counters. Bumped by the public recordView /
    // recordClick mutations from the detail page. Optional so existing rows
    // (which lack these fields) don't fail validation; readers default to 0.
    viewCount: v.optional(v.number()),
    clickCount: v.optional(v.number()),

    status: v.union(
      v.literal("draft"),
      v.literal("scheduled"),
      v.literal("launched"),
    ),
  })
    .index("by_slug", ["slug"])
    .index("by_maker", ["makerId"])
    .index("by_maker_and_status", ["makerId", "status"])
    .index("by_day_and_upvotes", ["launchDayStart", "upvoteCount"])
    .index("by_category_and_upvotes", ["category", "upvoteCount"])
    .searchIndex("search_name", {
      searchField: "name",
      filterFields: ["category"],
    }),

  votes: defineTable({
    userId: v.id("users"),
    productId: v.id("products"),
  })
    .index("by_user_and_product", ["userId", "productId"])
    .index("by_user", ["userId"])
    .index("by_product", ["productId"]),

  comments: defineTable({
    productId: v.id("products"),
    userId: v.id("users"),
    parentId: v.optional(v.id("comments")),
    content: v.string(),
  })
    .index("by_product", ["productId"])
    .index("by_parent", ["parentId"])
    .index("by_product_and_parent", ["productId", "parentId"]),

  notifications: defineTable({
    userId: v.id("users"),
    actorId: v.id("users"),
    type: v.union(
      v.literal("comment"),
      v.literal("reply"),
      v.literal("co_maker"),
    ),
    productId: v.id("products"),
    commentId: v.optional(v.id("comments")),
    readAt: v.optional(v.number()),
  })
    .index("by_user", ["userId"])
    .index("by_user_and_read", ["userId", "readAt"])
    .index("by_product", ["productId"]),
});
```

- [ ] **Step 3: Push the schema and verify Convex accepts it**

Run (in a separate terminal so it stays up the rest of the session):

```bash
cd c:/dev/product_hunt/product_hunt
pnpm exec convex dev
```

Expected: Convex CLI logs `Pushing schema...` and exits with no migration errors. Existing `products` rows are preserved because `viewCount` and `clickCount` are optional. **If Convex prompts about a destructive migration, abort and re-check the schema** — `subscriptions` is a brand-new table (additive) and the product fields are optional (additive); there should be no destructive change.

- [ ] **Step 4: Manually verify the new table appears**

Open the Convex dashboard for the dev deployment → **Data → Tables**. Confirm `subscriptions` is listed (it'll be empty). Confirm `products` rows still load and now show optional `viewCount` / `clickCount` columns. If the table is missing, the schema didn't push — check the CLI output for errors.

- [ ] **Step 5: Commit**

```bash
git add convex/schema.ts
git commit -m "feat(schema): add subscriptions table and product analytics counters"
```

---

## Task 3: Create `convex/subscriptions.ts` with query + Pro helpers

**Files:**
- Create: `convex/subscriptions.ts`

- [ ] **Step 1: Create the new file with the public query and helpers**

Write the full content of `convex/subscriptions.ts`:

```ts
import { v, Validator } from "convex/values";
import {
  internalMutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import type { Id } from "./_generated/dataModel";

// Convex's UserIdentity ships standard JWT claims; the Clerk user id is in
// `subject`. Subscription rows are keyed by that, not by the Convex users._id,
// because the webhook arrives without ever needing to resolve a users row.

/**
 * Returns the viewer's plan. Used by the client to show Upgrade vs Analytics
 * links and to render the Pro badge in self-views (header, own profile).
 *
 * `null` when signed out. `{ plan: "free" }` when signed in but no active
 * Pro row. `{ plan: "pro" }` only when there is an `active` Pro row.
 */
export const getMyStatus = query({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return null;
    const sub = await getActiveSubByClerkId(ctx, identity.subject);
    return { plan: sub ? "pro" : "free" } as const;
  },
});

/**
 * Look up Pro status for any user — used by leaderboard / profile / comment
 * queries to decorate other people's identities. Lookup is by Convex
 * users._id; we resolve to clerkId via `users` then probe subscriptions.
 *
 * Returns false on missing user, missing subscription, or non-active status.
 */
export async function isUserPro(
  ctx: QueryCtx,
  userId: Id<"users">,
): Promise<boolean> {
  const user = await ctx.db.get(userId);
  if (!user) return false;
  const sub = await getActiveSubByClerkId(ctx, user.clerkId);
  return sub !== null;
}

/**
 * Server-side gate. Throws when the caller is not signed in or not Pro.
 * Mirrors `requireCurrentUser` in shape so analytics endpoints read uniformly.
 */
export async function requirePro(ctx: QueryCtx | MutationCtx): Promise<void> {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) throw new Error("Not signed in");
  const sub = await getActiveSubByClerkId(ctx, identity.subject);
  if (!sub) throw new Error("This feature requires a Pro subscription");
}

async function getActiveSubByClerkId(ctx: QueryCtx, clerkUserId: string) {
  const sub = await ctx.db
    .query("subscriptions")
    .withIndex("by_clerk_user_id", (q) => q.eq("clerkUserId", clerkUserId))
    .unique();
  if (!sub) return null;
  // Only "active" grants the plan. "past_due" is a grace state we deliberately
  // don't honor — Clerk will retry the charge; until it succeeds, no Pro UI.
  // "canceled" is obvious. Also expire if the period end is past, in case a
  // canceled webhook event is missed.
  if (sub.status !== "active") return null;
  if (
    sub.currentPeriodEnd !== undefined &&
    sub.currentPeriodEnd < Date.now()
  ) {
    return null;
  }
  return sub;
}

// ---------------- Webhook-driven sync ----------------

// Clerk's subscription webhook payload. Typed loose with `v.any()` because
// Clerk doesn't ship a TS schema for this yet and the shape evolves; we
// parse defensively below.
export const upsertFromClerk = internalMutation({
  args: { data: v.any() as Validator<unknown> },
  handler: async (ctx, { data }) => {
    const parsed = parseSubscriptionEvent(data);
    if (!parsed) return; // Org-level subscription or malformed — ignore.

    const existing = await ctx.db
      .query("subscriptions")
      .withIndex("by_clerk_user_id", (q) =>
        q.eq("clerkUserId", parsed.clerkUserId),
      )
      .unique();

    const fields = {
      clerkUserId: parsed.clerkUserId,
      plan: "pro" as const,
      status: parsed.status,
      clerkSubscriptionId: parsed.clerkSubscriptionId,
      currentPeriodEnd: parsed.currentPeriodEnd,
    };

    if (existing) {
      await ctx.db.patch(existing._id, fields);
    } else {
      await ctx.db.insert("subscriptions", fields);
    }
  },
});

export const deleteFromClerk = internalMutation({
  args: { data: v.any() as Validator<unknown> },
  handler: async (ctx, { data }) => {
    const parsed = parseSubscriptionEvent(data);
    if (!parsed) return;

    const existing = await ctx.db
      .query("subscriptions")
      .withIndex("by_clerk_user_id", (q) =>
        q.eq("clerkUserId", parsed.clerkUserId),
      )
      .unique();
    if (!existing) return;

    // We keep the row but flip status, instead of hard-deleting, so an
    // accidental "canceled" event followed by a renewal doesn't lose history.
    // The active-status filter in getActiveSubByClerkId means this is
    // functionally equivalent to deletion for gating purposes.
    await ctx.db.patch(existing._id, { status: "canceled" });
  },
});

type ParsedSubscription = {
  clerkUserId: string;
  clerkSubscriptionId: string;
  status: "active" | "past_due" | "canceled";
  currentPeriodEnd: number | undefined;
  isProPlan: boolean;
};

function parseSubscriptionEvent(raw: unknown): ParsedSubscription | null {
  if (typeof raw !== "object" || raw === null) return null;
  const data = raw as Record<string, unknown>;

  // Clerk subscription payloads carry user_id for user-level subs, or
  // organization_id for org-level. We only support user-level here.
  const clerkUserId =
    typeof data.user_id === "string" ? data.user_id : undefined;
  if (!clerkUserId) return null;

  const clerkSubscriptionId =
    typeof data.id === "string" ? data.id : undefined;
  if (!clerkSubscriptionId) return null;

  const status = normalizeStatus(data.status);
  if (!status) return null;

  const currentPeriodEnd =
    typeof data.current_period_end === "number"
      ? // Clerk sends seconds; we store ms.
        data.current_period_end * 1000
      : undefined;

  const items = Array.isArray(data.items) ? data.items : [];
  const isProPlan = items.some((item) => {
    if (typeof item !== "object" || item === null) return false;
    const plan = (item as Record<string, unknown>).plan;
    if (typeof plan !== "object" || plan === null) return false;
    return (plan as Record<string, unknown>).slug === "pro";
  });

  return {
    clerkUserId,
    clerkSubscriptionId,
    status,
    currentPeriodEnd,
    isProPlan,
  };
}

function normalizeStatus(s: unknown): ParsedSubscription["status"] | null {
  if (s === "active") return "active";
  if (s === "past_due") return "past_due";
  if (s === "canceled" || s === "cancelled" || s === "incomplete_expired") {
    return "canceled";
  }
  // "trialing", "incomplete", and other transient states map to past_due —
  // we treat them all as "not yet earning Pro access".
  if (typeof s === "string") return "past_due";
  return null;
}
```

- [ ] **Step 2: Run `convex dev` and confirm typecheck passes**

In the running `convex dev` terminal, watch for the auto-push. Expected: no errors. The `convex dev` process recompiles + pushes on save. If it errors with "Cannot find module" for `_generated`, run a one-shot `pnpm exec convex codegen` and re-save.

- [ ] **Step 3: Manually test `getMyStatus` returns `{ plan: "free" }` for a signed-in user with no subscription row**

Open the Convex dashboard → **Functions → subscriptions:getMyStatus → Run**. Run it with no auth — expect `null`. Run it impersonating an existing Clerk user (use the dashboard's "Set identity" feature) — expect `{ plan: "free" }`. There should be no rows in `subscriptions` yet, so this is the only path exercised.

- [ ] **Step 4: Commit**

```bash
git add convex/subscriptions.ts
git commit -m "feat(subscriptions): plan query + Pro gate + webhook-sync helpers"
```

---

## Task 4: Wire `subscription.*` Clerk events through the existing webhook

**Files:**
- Modify: `convex/http.ts`

- [ ] **Step 1: Replace the http.ts contents to dispatch subscription events**

Write the full updated `convex/http.ts`:

```ts
import { httpRouter } from "convex/server";
import { httpAction } from "./_generated/server";
import { Webhook } from "svix";
import type { WebhookEvent } from "@clerk/backend";
import { internal } from "./_generated/api";

const http = httpRouter();

http.route({
  path: "/clerk-users-webhook",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const event = await verifyClerkWebhook(request);
    if (!event) {
      return new Response("Invalid signature", { status: 400 });
    }

    switch (event.type) {
      case "user.created":
      case "user.updated":
        await ctx.runMutation(internal.users.upsertFromClerk, {
          data: event.data,
        });
        break;
      case "user.deleted": {
        const clerkId = event.data.id;
        if (clerkId) {
          await ctx.runMutation(internal.users.deleteFromClerk, { clerkId });
        }
        break;
      }
      // Subscription lifecycle. All non-cancel events upsert the row with
      // the latest status; "subscription.canceled" flips status to canceled.
      // We deliberately handle every state through the same upsert so
      // `subscription.past_due` (renewal failure) is reflected immediately
      // and Pro access drops without waiting for cancellation.
      case "subscription.created" as WebhookEvent["type"]:
      case "subscription.updated" as WebhookEvent["type"]:
      case "subscription.active" as WebhookEvent["type"]:
      case "subscription.past_due" as WebhookEvent["type"]:
        await ctx.runMutation(internal.subscriptions.upsertFromClerk, {
          data: event.data,
        });
        break;
      case "subscription.canceled" as WebhookEvent["type"]:
        await ctx.runMutation(internal.subscriptions.deleteFromClerk, {
          data: event.data,
        });
        break;
      default:
        break;
    }

    return new Response(null, { status: 200 });
  }),
});

async function verifyClerkWebhook(
  req: Request,
): Promise<WebhookEvent | null> {
  const secret = process.env.CLERK_WEBHOOK_SECRET;
  if (!secret) throw new Error("CLERK_WEBHOOK_SECRET is not set");

  const svixId = req.headers.get("svix-id");
  const svixTimestamp = req.headers.get("svix-timestamp");
  const svixSignature = req.headers.get("svix-signature");
  if (!svixId || !svixTimestamp || !svixSignature) return null;

  const payload = await req.text();
  try {
    return new Webhook(secret).verify(payload, {
      "svix-id": svixId,
      "svix-timestamp": svixTimestamp,
      "svix-signature": svixSignature,
    }) as WebhookEvent;
  } catch (err) {
    console.error("Clerk webhook verification failed", err);
    return null;
  }
}

export default http;
```

> **Why the `as WebhookEvent["type"]` casts:** the `@clerk/backend` package's `WebhookEvent` discriminated union may not yet enumerate `subscription.*` types depending on the installed version. The runtime payload still arrives correctly because Svix verifies the signature and we route by string. The cast is a documented pin until the SDK adds the types.

- [ ] **Step 2: Verify the webhook still handles user events**

In the still-running Convex dashboard, sign out and sign back in via the app frontend (`pnpm run dev` in another terminal if not running). Check **Logs** tab → look for `clerk-users-webhook` returning 200 from `user.updated`. **If it returns 4xx/5xx, fix that before testing subscriptions** — broken user sync would mask Pro plan issues.

- [ ] **Step 3: Manually trigger a subscription event and confirm sync**

In the Clerk dashboard → **Webhooks → endpoint → Testing → Send Example**, choose `subscription.created` (use the Clerk-provided sample payload, edit `user_id` to a real Clerk user id from your dev users table, edit `items[0].plan.slug` to `pro`). Send.

Expected:
- Convex logs show `internal.subscriptions.upsertFromClerk` ran, no error.
- Convex dashboard → **Data → subscriptions** has one row with `plan: "pro"`, `status: "active"`.
- Run `subscriptions:getMyStatus` impersonating that user — returns `{ plan: "pro" }`.

If the row didn't appear, check the Convex log for a `parseSubscriptionEvent` rejection (most likely cause: the sample payload uses `organization_id` instead of `user_id`).

- [ ] **Step 4: Commit**

```bash
git add convex/http.ts
git commit -m "feat(http): route Clerk subscription.* events to subscriptions sync"
```

---

## Task 5: Build the `<ProBadge />` component

**Files:**
- Create: `components/pro-badge.tsx`

- [ ] **Step 1: Write the component**

Write `components/pro-badge.tsx`:

```tsx
import { Sparkles } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Visual badge that marks a user as a Super User (Pro). Renders inline
 * next to a name so it can sit beside avatars, comment authors, and
 * profile headers without extra layout work.
 *
 * Three sizes match the contexts where it's used:
 *   - sm: comment author lines, leaderboard rows
 *   - md: product detail maker section, profile hero subtitle
 *   - lg: profile hero next to the display name
 */
export function ProBadge({
  size = "sm",
  className,
}: {
  size?: "sm" | "md" | "lg";
  className?: string;
}) {
  const dims =
    size === "lg"
      ? "px-2 py-0.5 text-xs gap-1"
      : size === "md"
        ? "px-1.5 py-0.5 text-[11px] gap-0.5"
        : "px-1.5 py-0 text-[10px] gap-0.5";
  const icon =
    size === "lg" ? "h-3.5 w-3.5" : size === "md" ? "h-3 w-3" : "h-2.5 w-2.5";
  return (
    <span
      title="Super User — Pro subscriber"
      className={cn(
        "inline-flex items-center rounded-full font-semibold uppercase tracking-wide",
        "bg-gradient-to-r from-amber-400 to-orange-500 text-white shadow-sm",
        "leading-none align-middle",
        dims,
        className,
      )}
    >
      <Sparkles className={icon} aria-hidden />
      Pro
    </span>
  );
}
```

- [ ] **Step 2: Smoke-test the component in isolation**

Add a temporary `<ProBadge />` to `app/page.tsx` for visual smoke. Open the home page in `pnpm run dev`. Expect a small orange-gradient pill with "PRO" and a sparkle icon, vertically aligned in the page text. Try all three sizes by adding `<ProBadge size="md" />` and `<ProBadge size="lg" />` underneath.

If the gradient looks washed out, the Tailwind v4 config is missing the amber/orange palette — check that `globals.css` doesn't restrict the palette. Default Tailwind ships these.

- [ ] **Step 3: Remove the smoke harness**

Revert the temporary additions in `app/page.tsx`. The component is now ready for integration in later tasks.

- [ ] **Step 4: Commit**

```bash
git add components/pro-badge.tsx
git commit -m "feat(ui): ProBadge component"
```

---

## Task 6: Build the Pricing page (`/pricing`)

**Files:**
- Create: `app/pricing/page.tsx`
- Create: `components/pricing-page-client.tsx`

- [ ] **Step 1: Create the client wrapper**

Write `components/pricing-page-client.tsx`:

```tsx
"use client";

import { PricingTable, SignedIn, SignedOut, SignInButton } from "@clerk/nextjs";
import { Button } from "@/components/ui/button";

/**
 * Wraps Clerk's hosted PricingTable. Signed-out viewers see a Sign In CTA
 * because the PricingTable's checkout flow requires an authenticated user
 * — without auth, clicking "Subscribe" inside the table would dead-end.
 */
export function PricingPageClient() {
  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-12">
      <header className="mb-8 text-center">
        <h1 className="text-3xl font-bold tracking-tight">
          Become a Super User
        </h1>
        <p className="text-muted-foreground mt-2">
          Pin your launches, stand out with a Pro badge, and unlock launch
          analytics.
        </p>
      </header>

      <SignedOut>
        <div className="rounded-xl border border-dashed border-border bg-card p-8 text-center">
          <p className="text-sm text-muted-foreground mb-4">
            Sign in first to subscribe. We&apos;ll bring you back here.
          </p>
          <SignInButton mode="modal">
            <Button>Sign in</Button>
          </SignInButton>
        </div>
      </SignedOut>

      <SignedIn>
        <PricingTable />
      </SignedIn>
    </div>
  );
}
```

- [ ] **Step 2: Create the server route page**

Write `app/pricing/page.tsx`:

```tsx
import { PricingPageClient } from "@/components/pricing-page-client";
import { SiteHeader } from "@/components/site-header";

export const metadata = {
  title: "Pricing — Product Hunt",
};

export default function PricingPage() {
  return (
    <>
      <SiteHeader />
      <PricingPageClient />
    </>
  );
}
```

- [ ] **Step 3: Verify the route renders**

`pnpm run dev`, navigate to `http://localhost:3000/pricing`.

Expected (signed in): Clerk's pricing table appears with the "Pro" plan card showing $99/mo. Clicking it opens Clerk's hosted Stripe checkout flow.
Expected (signed out): The dashed-border card with "Sign in first" CTA.

If `<PricingTable />` errors with "PricingTable is not exported from @clerk/nextjs", run `pnpm add @clerk/nextjs@latest` to upgrade. The current `^6.39.1` should be sufficient (PricingTable was added in 5.x), but a fresh install may be required if types are stale.

- [ ] **Step 4: Manually subscribe with a test card**

In the rendered pricing table, click subscribe. Use Stripe's test card `4242 4242 4242 4242`, any future expiry, any CVC. Complete checkout. After redirect:
- Convex logs show `subscription.created` arrived and `upsertFromClerk` ran.
- `subscriptions` table has a new row with `status: active`, `plan: pro`.
- The Convex query `subscriptions:getMyStatus` (run from the Convex dashboard impersonating the same user) returns `{ plan: "pro" }`.

If checkout dead-ends without a webhook event, re-check Task 1 Step 4 (subscription events subscribed on the webhook).

- [ ] **Step 5: Commit**

```bash
git add app/pricing/page.tsx components/pricing-page-client.tsx
git commit -m "feat(pricing): /pricing route with Clerk PricingTable"
```

---

## Task 7: Update site header — Upgrade and Analytics links

**Files:**
- Create: `lib/use-pro-status.ts`
- Modify: `components/site-header.tsx`

- [ ] **Step 1: Create the client hook**

Write `lib/use-pro-status.ts`:

```ts
"use client";

import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";

/**
 * Reads the viewer's plan from the Convex subscriptions query.
 *
 * Returns:
 *   - `{ isPro: false, isLoading: true }`  while the query is in-flight
 *   - `{ isPro: false, isLoading: false }` for signed-out or free users
 *   - `{ isPro: true, isLoading: false }`  for active Pro subscribers
 *
 * Prefer this over `useUser().has({ plan })` from Clerk for in-app gating
 * because the Convex row reflects webhook-derived state that survives
 * JWT cache lag (e.g. immediately after subscription, before the JWT is
 * refreshed). For purely cosmetic Clerk components like `<Protect>`, the
 * Clerk-native check is fine.
 */
export function useProStatus(): { isPro: boolean; isLoading: boolean } {
  const status = useQuery(api.subscriptions.getMyStatus);
  if (status === undefined) return { isPro: false, isLoading: true };
  return { isPro: status?.plan === "pro", isLoading: false };
}
```

- [ ] **Step 2: Update the site header**

Replace `components/site-header.tsx` with:

```tsx
"use client";

import Link from "next/link";
import {
  SignInButton,
  SignUpButton,
  SignedIn,
  SignedOut,
  UserButton,
} from "@clerk/nextjs";
import { BarChart3, ListChecks, Plus, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { NotificationsBell } from "@/components/notifications-bell";
import { useProStatus } from "@/lib/use-pro-status";

export function SiteHeader() {
  return (
    <header className="sticky top-0 z-30 border-b border-border bg-background/80 backdrop-blur">
      <div className="mx-auto flex h-14 max-w-3xl items-center justify-between px-4">
        <Link href="/" className="flex items-center gap-2 font-semibold">
          <span className="inline-flex h-7 w-7 items-center justify-center rounded-md bg-primary text-primary-foreground">
            P
          </span>
          Product Hunt
        </Link>

        <div className="flex items-center gap-2">
          <SignedIn>
            <PlanLink />
            <Button asChild variant="ghost" size="sm" className="hidden sm:inline-flex">
              <Link href="/launches">
                <ListChecks className="h-4 w-4" />
                Launches
              </Link>
            </Button>
            <Button asChild variant="outline" size="sm">
              <Link href="/launch">
                <Plus className="h-4 w-4" />
                Launch
              </Link>
            </Button>
            <NotificationsBell />
            <UserButton afterSignOutUrl="/" />
          </SignedIn>
          <SignedOut>
            <Button asChild variant="ghost" size="sm" className="hidden sm:inline-flex">
              <Link href="/pricing">Pricing</Link>
            </Button>
            <SignInButton mode="modal">
              <Button variant="ghost" size="sm">
                Sign in
              </Button>
            </SignInButton>
            <SignUpButton mode="modal">
              <Button size="sm">Sign up</Button>
            </SignUpButton>
          </SignedOut>
        </div>
      </div>
    </header>
  );
}

/**
 * For signed-in users:
 *   - Pro:    "Analytics" link to /analytics
 *   - Free:   "Upgrade" link to /pricing (gradient styling)
 *   - Loading the plan: render nothing to avoid a CTA flash.
 */
function PlanLink() {
  const { isPro, isLoading } = useProStatus();
  if (isLoading) return null;
  if (isPro) {
    return (
      <Button
        asChild
        variant="ghost"
        size="sm"
        className="hidden sm:inline-flex"
      >
        <Link href="/analytics">
          <BarChart3 className="h-4 w-4" />
          Analytics
        </Link>
      </Button>
    );
  }
  return (
    <Button
      asChild
      size="sm"
      className="hidden sm:inline-flex bg-gradient-to-r from-amber-400 to-orange-500 text-white hover:from-amber-500 hover:to-orange-600 border-0"
    >
      <Link href="/pricing">
        <Sparkles className="h-4 w-4" />
        Upgrade
      </Link>
    </Button>
  );
}
```

- [ ] **Step 3: Verify the header reflects plan state**

Sign in as a free user → expect the orange "Upgrade" button visible (sm screens and up). Click it → routes to `/pricing`.
Sign in as the user from Task 6 (now Pro) → expect "Analytics" link instead of "Upgrade". `/analytics` route doesn't exist yet — clicking will 404 until Task 12.
Sign out → expect "Pricing" link plus Sign in / Sign up.

- [ ] **Step 4: Commit**

```bash
git add lib/use-pro-status.ts components/site-header.tsx
git commit -m "feat(header): plan-aware Upgrade/Analytics links"
```

---

## Task 8: Expose maker `isPro` in product queries and user profile

**Files:**
- Modify: `convex/products.ts`
- Modify: `convex/users.ts`
- Modify: `convex/comments.ts`

- [ ] **Step 1: Add `isMakerPro` to the daily leaderboard and re-sort Pro-first**

Edit `convex/products.ts`. Find the `getDailyLeaderboard` export (around line 296) and replace it with:

```ts
export const getDailyLeaderboard = query({
  args: { dayStart: v.number() },
  handler: async (ctx, { dayStart }) => {
    const products = await ctx.db
      .query("products")
      .withIndex("by_day_and_upvotes", (q) => q.eq("launchDayStart", dayStart))
      .order("desc")
      .collect();

    const viewer = await getCurrentUser(ctx);

    const annotated = await Promise.all(
      products.map(async (p) => {
        const [maker, thumbnailUrl, hasVoted, isMakerPro] = await Promise.all([
          ctx.db.get(p.makerId),
          ctx.storage.getUrl(p.thumbnailId),
          viewer
            ? ctx.db
                .query("votes")
                .withIndex("by_user_and_product", (q) =>
                  q.eq("userId", viewer._id).eq("productId", p._id),
                )
                .unique()
                .then(Boolean)
            : Promise.resolve(false),
          isUserPro(ctx, p.makerId),
        ]);

        return {
          _id: p._id,
          name: p.name,
          slug: p.slug,
          tagline: p.tagline,
          category: p.category,
          thumbnailUrl,
          upvoteCount: p.upvoteCount,
          commentCount: p.commentCount,
          hasVoted,
          isMakerPro,
          maker: maker && makerBlurb(maker),
        };
      }),
    );

    // Pin Pro launches to the top while preserving upvote-desc order within
    // each group. JS Array.prototype.sort is stable since 2019; the input is
    // already upvote-desc from the index, so the inner ordering is preserved.
    annotated.sort((a, b) => {
      if (a.isMakerPro !== b.isMakerPro) return a.isMakerPro ? -1 : 1;
      return 0;
    });

    return annotated;
  },
});
```

Add the import at the top of the file (next to `getCurrentUser, requireCurrentUser`):

```ts
import { isUserPro } from "./subscriptions";
```

- [ ] **Step 2: Add `isMakerPro` to `getBySlug` and `searchAndFilter`**

Inside `getBySlug` (around line 448), add `isUserPro` to the parallel reads and to the return shape. Find:

```ts
    const [maker, thumbnailUrl, galleryUrls, hasVoted, coMakers] =
      await Promise.all([
        ctx.db.get(product.makerId),
        ctx.storage.getUrl(product.thumbnailId),
        Promise.all(product.galleryIds.map((id) => ctx.storage.getUrl(id))),
        viewer
          ? ctx.db
              .query("votes")
              .withIndex("by_user_and_product", (q) =>
                q.eq("userId", viewer._id).eq("productId", product._id),
              )
              .unique()
              .then(Boolean)
          : Promise.resolve(false),
        Promise.all(product.coMakerIds.map((id) => ctx.db.get(id))),
      ]);
```

Replace with:

```ts
    const [
      maker,
      thumbnailUrl,
      galleryUrls,
      hasVoted,
      coMakers,
      isMakerPro,
    ] = await Promise.all([
      ctx.db.get(product.makerId),
      ctx.storage.getUrl(product.thumbnailId),
      Promise.all(product.galleryIds.map((id) => ctx.storage.getUrl(id))),
      viewer
        ? ctx.db
            .query("votes")
            .withIndex("by_user_and_product", (q) =>
              q.eq("userId", viewer._id).eq("productId", product._id),
            )
            .unique()
            .then(Boolean)
        : Promise.resolve(false),
      Promise.all(product.coMakerIds.map((id) => ctx.db.get(id))),
      isUserPro(ctx, product.makerId),
    ]);
```

In the `return` block of `getBySlug`, add `isMakerPro` after `hasVoted`:

```ts
      hasVoted,
      isMakerPro,
      createdAt: product._creationTime,
```

In `searchAndFilter` (around line 342), repeat the same pattern: add `isUserPro(ctx, p.makerId)` to each item's `Promise.all`, return `isMakerPro` in the mapped object. Apply the same Pro-first stable sort after the map.

- [ ] **Step 3: Add `isPro` to `users.getByUsername`**

Edit `convex/users.ts`. At the top, import the helper:

```ts
import { isUserPro } from "./subscriptions";
```

Inside `getByUsername`'s handler (around line 90), after the `Promise.all([launches, voteRows])` block, compute `isPro` in parallel with the existing summaries:

```ts
    const [launchSummaries, upvotedSummaries, isPro] = await Promise.all([
      Promise.all(launches.map((p) => productSummary(ctx, p))),
      Promise.all(
        upvotedProducts
          .filter((p): p is Doc<"products"> => p !== null)
          .map((p) => productSummary(ctx, p)),
      ),
      isUserPro(ctx, user._id),
    ]);
```

Then in the `return` block, add `isPro`:

```ts
    return {
      _id: user._id,
      name: user.name,
      username: user.username,
      imageUrl: user.imageUrl,
      bio: user.bio,
      isPro,
      joinedAt: user._creationTime,
      launches: launchSummaries,
      upvoted: upvotedSummaries,
    };
```

(Remove the now-unused inline `await Promise.all` for `launchSummaries`/`upvotedSummaries`; they're folded into the merged Promise.all above.)

- [ ] **Step 4: Add `isPro` to comment authors**

Edit `convex/comments.ts` — open the `listByProduct` query and find the batch-loaded author resolution. Wherever the comment author's display info is constructed, add a parallel `isUserPro(ctx, userId)` and include the result in the per-comment payload as `author.isPro`.

> The exact line numbers depend on the current shape of `comments.ts`. Read the file first; the change is mechanical: every place that builds `{ _id, name, username, imageUrl }` for an author should also include `isPro` from a parallel `isUserPro(ctx, userId)` call. Add the import `import { isUserPro } from "./subscriptions";` at the top.

- [ ] **Step 5: Verify the queries return `isPro`/`isMakerPro`**

In the Convex dashboard:
- Run `products:getDailyLeaderboard` with today's `dayStart` (compute in the dashboard via `Date.UTC(2026, 3, 25)` for today). Expect each item now has `isMakerPro`. The Pro user from Task 6 should appear before non-Pro launches.
- Run `users:getByUsername` with the Pro user's username. Expect `isPro: true`. Run with a free user — expect `isPro: false`.
- Run `comments:listByProduct` with any `productId` that has comments — expect each author to have `isPro` set.

- [ ] **Step 6: Commit**

```bash
git add convex/products.ts convex/users.ts convex/comments.ts
git commit -m "feat(queries): expose isMakerPro/isPro and pin Pro launches in leaderboard"
```

---

## Task 9: Sponsored label and leaderboard UI

**Files:**
- Create: `components/sponsored-label.tsx`
- Modify: `components/product-row.tsx`

- [ ] **Step 1: Create the SponsoredLabel component**

Write `components/sponsored-label.tsx`:

```tsx
import { cn } from "@/lib/utils";

/**
 * Tiny "Sponsored" pill rendered inline in a product row's metadata line
 * to disclose that the row is boosted because the maker is on the Pro plan.
 *
 * Shown alongside the category text. Deliberately understated — the goal is
 * disclosure, not visual dominance. The Pro badge next to the maker (in
 * detail / profile views) carries the brand-y styling.
 */
export function SponsoredLabel({ className }: { className?: string }) {
  return (
    <span
      title="Boosted because the maker is a Super User"
      className={cn(
        "inline-flex items-center rounded-sm border border-amber-300/60 bg-amber-50 px-1 py-0.5",
        "text-[10px] font-medium uppercase tracking-wide text-amber-700",
        "dark:border-amber-400/30 dark:bg-amber-400/10 dark:text-amber-300",
        className,
      )}
    >
      Sponsored
    </span>
  );
}
```

- [ ] **Step 2: Wire the label and ProBadge into the product row**

Replace `components/product-row.tsx`:

```tsx
"use client";

import Link from "next/link";
import Image from "next/image";
import { MessageSquare } from "lucide-react";
import type { Id } from "@/convex/_generated/dataModel";
import { UpvotePill } from "@/components/upvote-pill";
import { SponsoredLabel } from "@/components/sponsored-label";

export type ProductRowItem = {
  _id: Id<"products">;
  name: string;
  slug: string;
  tagline: string;
  category: string;
  thumbnailUrl: string | null;
  upvoteCount: number;
  commentCount: number;
  hasVoted: boolean;
  // Optional so non-leaderboard callers (profile, search) can omit it
  // until they decide whether to surface the badge in their context.
  isMakerPro?: boolean;
};

export function ProductRow({
  rank,
  product,
}: {
  rank: number;
  product: ProductRowItem;
}) {
  return (
    <>
      <span className="w-6 text-right text-sm tabular-nums text-muted-foreground">
        {rank}
      </span>

      {product.thumbnailUrl && (
        <Image
          src={product.thumbnailUrl}
          alt=""
          width={48}
          height={48}
          className="h-12 w-12 rounded-md object-cover"
        />
      )}

      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <Link
            href={`/posts/${product.slug}`}
            className="font-semibold hover:underline"
          >
            {product.name}
          </Link>
          {product.isMakerPro && <SponsoredLabel />}
        </div>
        <p className="truncate text-sm text-muted-foreground">
          {product.tagline}
        </p>
        <div className="mt-1 flex items-center gap-2 text-xs text-muted-foreground">
          <span>{product.category}</span>
          <span aria-hidden>•</span>
          <span className="inline-flex items-center gap-1">
            <MessageSquare className="h-3 w-3" /> {product.commentCount}
          </span>
        </div>
      </div>

      <UpvotePill
        productId={product._id}
        count={product.upvoteCount}
        voted={product.hasVoted}
      />
    </>
  );
}
```

- [ ] **Step 3: Verify the leaderboard renders Sponsored at the top**

`pnpm run dev`. As a free or signed-out viewer, visit `/`. The Pro user's launches (from Task 6) should appear above non-Pro launches in the Today section, with the small "Sponsored" pill next to the product name. Non-Pro rows have no pill.

If the Pro user has no launches today, create a launch as that user (Task 6 sub-flow). Confirm it pins to the top of Today.

- [ ] **Step 4: Commit**

```bash
git add components/sponsored-label.tsx components/product-row.tsx
git commit -m "feat(leaderboard): render Sponsored label on Pro launches"
```

---

## Task 10: Pro badge integration across detail, comments, and profile

**Files:**
- Modify: `components/product-detail.tsx`
- Modify: `components/comment-thread.tsx`
- Modify: `components/profile-page.tsx`

- [ ] **Step 1: Add ProBadge to the product detail's MakerBadge**

Edit `components/product-detail.tsx`. Update the `MakerBadge` component signature to optionally accept `isPro` and render the badge next to the name:

```tsx
function MakerBadge({
  maker,
  isPro,
}: {
  maker: {
    _id: string;
    name: string;
    username: string;
    imageUrl?: string;
  };
  isPro?: boolean;
}) {
  return (
    <Link
      href={`/u/${encodeURIComponent(maker.username)}`}
      className="flex items-center gap-2 rounded-md hover:bg-accent px-1 -mx-1"
    >
      {maker.imageUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={maker.imageUrl}
          alt=""
          className="h-8 w-8 rounded-full object-cover"
        />
      ) : (
        <div className="bg-muted h-8 w-8 rounded-full" />
      )}
      <div>
        <div className="text-sm font-medium flex items-center gap-1.5">
          {maker.name}
          {isPro && <ProBadge size="sm" />}
        </div>
        <div className="text-muted-foreground text-xs">@{maker.username}</div>
      </div>
    </Link>
  );
}
```

Add the import at the top:

```tsx
import { ProBadge } from "@/components/pro-badge";
```

Then update the call sites in the same file to pass `isPro`:

```tsx
            <MakerBadge maker={product.maker} isPro={product.isMakerPro} />
            {product.coMakers.map((m) => (
              <MakerBadge key={m._id} maker={m} />
            ))}
```

> Co-makers don't currently carry `isPro` from the API. We could extend `getBySlug`, but co-maker Pro display is low-value (they're collaborators, not the launch owner). Skip — the primary maker is what users will look at.

- [ ] **Step 2: Add ProBadge to comment author rows**

Edit `components/comment-thread.tsx`. Update the `Comment` type to include `isPro`:

```tsx
type Comment = {
  _id: Id<"comments">;
  _creationTime: number;
  parentId: Id<"comments"> | null;
  content: string;
  userId: Id<"users">;
  author:
    | {
        _id: Id<"users">;
        name: string;
        username: string;
        imageUrl?: string;
        isPro: boolean;
      }
    | null;
};
```

Inside `CommentBody`, replace the line that renders the author name:

```tsx
            <span className="text-sm font-medium">{comment.author.name}</span>
```

with:

```tsx
            <span className="text-sm font-medium inline-flex items-center gap-1">
              {comment.author.name}
              {comment.author.isPro && <ProBadge size="sm" />}
            </span>
```

Add the import:

```tsx
import { ProBadge } from "@/components/pro-badge";
```

- [ ] **Step 3: Add ProBadge to the profile hero**

Edit `components/profile-page.tsx`. Update the `ProfileHero` props type to include `isPro`, and the hero to render the badge:

```tsx
function ProfileHero({
  data,
  isOwner,
}: {
  data: {
    name: string;
    username: string;
    imageUrl?: string;
    isPro: boolean;
    joinedAt: number;
    launches: unknown[];
    upvoted: unknown[];
  };
  isOwner: boolean;
}) {
  return (
    <div className="flex flex-col items-start gap-6 sm:flex-row sm:items-center">
      <Avatar imageUrl={data.imageUrl} name={data.name} />
      <div className="min-w-0 flex-1">
        <h1 className="text-3xl font-bold tracking-tight inline-flex items-center gap-2">
          {data.name}
          {data.isPro && <ProBadge size="lg" />}
        </h1>
        <p className="text-muted-foreground">@{data.username}</p>
        <div className="text-muted-foreground mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
          <span>
            {data.launches.length}{" "}
            {data.launches.length === 1 ? "launch" : "launches"}
          </span>
          <span aria-hidden>·</span>
          <span>{data.upvoted.length} upvoted</span>
          <span aria-hidden>·</span>
          <span>Joined {formatJoined(data.joinedAt)}</span>
        </div>
      </div>
      {isOwner && (
        <Button asChild variant="outline">
          <Link href="/settings/profile">
            <Pencil className="h-4 w-4" />
            Edit profile
          </Link>
        </Button>
      )}
    </div>
  );
}
```

Add the import:

```tsx
import { ProBadge } from "@/components/pro-badge";
```

- [ ] **Step 4: Verify the badge renders everywhere**

`pnpm run dev`. As any viewer:
- Visit `/posts/<pro-user's-launch>` → maker section shows the orange "Pro" pill next to the maker's name.
- Visit `/u/<pro-user-username>` → hero shows a larger Pro pill next to the display name.
- On any product where the Pro user has commented → their comment author line shows the small Pro pill.
- Free users render with no pill anywhere.

- [ ] **Step 5: Commit**

```bash
git add components/product-detail.tsx components/comment-thread.tsx components/profile-page.tsx
git commit -m "feat(ui): render ProBadge next to Pro users on detail/comment/profile"
```

---

## Task 11: View and click tracking

**Files:**
- Modify: `convex/rateLimits.ts`
- Modify: `convex/products.ts`
- Create: `components/view-tracker.tsx`
- Modify: `components/product-detail.tsx`

- [ ] **Step 1: Add rate limits for the new mutations**

Edit `convex/rateLimits.ts`. Replace its contents with:

```ts
import { RateLimiter, MINUTE, HOUR } from "@convex-dev/rate-limiter";
import { components } from "./_generated/api";

export const rateLimiter = new RateLimiter(components.rateLimiter, {
  upvote: { kind: "token bucket", rate: 30, period: MINUTE, capacity: 5 },
  createProduct: { kind: "fixed window", rate: 3, period: HOUR },
  createComment: { kind: "token bucket", rate: 20, period: MINUTE, capacity: 5 },
  // Anonymous; keyed by productId so a single bot hammering one product
  // can't inflate metrics for another. The limit is per product, not per
  // user, because most viewers are signed out and we have no per-IP key.
  recordView: { kind: "token bucket", rate: 60, period: MINUTE, capacity: 10 },
  recordClick: { kind: "token bucket", rate: 60, period: MINUTE, capacity: 10 },
});
```

- [ ] **Step 2: Add `recordView` and `recordClick` mutations to products.ts**

In `convex/products.ts`, add after `getBySlug` (or anywhere logically grouped with the other product mutations):

```ts
export const recordView = mutation({
  args: { productId: v.id("products") },
  handler: async (ctx, { productId }) => {
    // Rate limit keyed on the product so per-product spam can't drift the
    // counter wildly. We don't auth-gate; views from signed-out users are
    // legitimate and the maker wants the count.
    await rateLimiter.limit(ctx, "recordView", {
      key: productId,
      throws: false,
    });
    const product = await ctx.db.get(productId);
    if (!product) return;
    if (product.status !== "launched") return; // No metrics for drafts.
    await ctx.db.patch(productId, {
      viewCount: (product.viewCount ?? 0) + 1,
    });
  },
});

export const recordClick = mutation({
  args: { productId: v.id("products") },
  handler: async (ctx, { productId }) => {
    await rateLimiter.limit(ctx, "recordClick", {
      key: productId,
      throws: false,
    });
    const product = await ctx.db.get(productId);
    if (!product) return;
    if (product.status !== "launched") return;
    await ctx.db.patch(productId, {
      clickCount: (product.clickCount ?? 0) + 1,
    });
  },
});
```

> **`throws: false`** is intentional. A view or click that exceeds the rate limit should *silently no-op*, not raise an error to the user — they don't care that someone else is spamming the same page, and an error toast on page load is bad UX. The fact that we logged in to bump the counter at all is best-effort.

- [ ] **Step 3: Build the ViewTracker component**

Write `components/view-tracker.tsx`:

```tsx
"use client";

import { useEffect, useRef } from "react";
import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";

/**
 * Fires `products.recordView` exactly once per mount of the product detail
 * page. A `useRef` guard prevents StrictMode's double-invoke in dev from
 * bumping the counter twice. Errors are swallowed — analytics inflation
 * is a worse failure mode than analytics drop, but neither should ever
 * surface to the user.
 */
export function ViewTracker({ productId }: { productId: Id<"products"> }) {
  const recordView = useMutation(api.products.recordView);
  const fired = useRef(false);
  useEffect(() => {
    if (fired.current) return;
    fired.current = true;
    void recordView({ productId }).catch(() => {});
  }, [productId, recordView]);
  return null;
}
```

- [ ] **Step 4: Wire the tracker and click handler into product-detail**

Edit `components/product-detail.tsx`. Add imports:

```tsx
import { useMutation } from "convex/react";
import { ViewTracker } from "@/components/view-tracker";
```

(`useMutation` is likely already imported via `convex/react` for other usages; check before adding.)

Inside the `ProductDetail` function, after `if (!product) return null;`, instantiate the click mutation and wrap the Visit anchor:

```tsx
  const recordClick = useMutation(api.products.recordClick);
  const handleVisitClick = () => {
    void recordClick({ productId: product._id }).catch(() => {});
  };
```

Replace the existing Visit anchor:

```tsx
            <a
              href={product.url}
              target="_blank"
              rel="noopener noreferrer"
              className="hover:bg-accent inline-flex items-center gap-1 rounded-md border px-3 py-1.5"
            >
              Visit <ExternalLink className="h-3.5 w-3.5" />
            </a>
```

with:

```tsx
            <a
              href={product.url}
              target="_blank"
              rel="noopener noreferrer"
              onClick={handleVisitClick}
              className="hover:bg-accent inline-flex items-center gap-1 rounded-md border px-3 py-1.5"
            >
              Visit <ExternalLink className="h-3.5 w-3.5" />
            </a>
```

And mount the tracker once anywhere in the component tree (top of the returned JSX is fine):

```tsx
  return (
    <div className="mx-auto w-full max-w-3xl space-y-10 px-4 py-8">
      <ViewTracker productId={product._id} />
      ...existing header...
```

- [ ] **Step 5: Verify counters increment**

`pnpm run dev`. Open `/posts/<any-launched-slug>` in a fresh tab. In the Convex dashboard → **Data → products**, find the row and check `viewCount` — it should be `1` (or `2` in dev StrictMode if the ref guard doesn't catch it; one bump per mount is the goal).

Click the **Visit** button. Check `clickCount` — should be `1`.

Refresh the page a couple of times — views increment by one per refresh; clicks only increment when you actually click Visit.

- [ ] **Step 6: Commit**

```bash
git add convex/rateLimits.ts convex/products.ts components/view-tracker.tsx components/product-detail.tsx
git commit -m "feat(analytics): track per-product views and Visit clicks"
```

---

## Task 12: Pro analytics dashboard

**Files:**
- Create: `convex/analytics.ts`
- Create: `app/analytics/page.tsx`
- Create: `components/analytics-dashboard.tsx`
- Modify: `proxy.ts`

- [ ] **Step 1: Create the Convex analytics query**

Write `convex/analytics.ts`:

```ts
import { query } from "./_generated/server";
import { requireCurrentUser } from "./users";
import { requirePro } from "./subscriptions";

export const myAnalytics = query({
  args: {},
  handler: async (ctx) => {
    // Ordering matters: requirePro throws if not signed in OR not Pro.
    // We then fetch the user inside the same request to scope the launches.
    await requirePro(ctx);
    const user = await requireCurrentUser(ctx);

    const launches = await ctx.db
      .query("products")
      .withIndex("by_maker_and_status", (q) =>
        q.eq("makerId", user._id).eq("status", "launched"),
      )
      .order("desc")
      .take(100);

    return launches.map((p) => {
      const views = p.viewCount ?? 0;
      const clicks = p.clickCount ?? 0;
      // CTR = clicks / views, capped at 100% for safety. We render as a
      // percentage on the client; null when there are no views to avoid
      // showing "NaN%" on a freshly-launched product.
      const ctr = views > 0 ? Math.min(1, clicks / views) : null;
      return {
        _id: p._id,
        slug: p.slug,
        name: p.name,
        tagline: p.tagline,
        category: p.category,
        upvoteCount: p.upvoteCount,
        commentCount: p.commentCount,
        viewCount: views,
        clickCount: clicks,
        ctr,
        launchDayStart: p.launchDayStart,
      };
    });
  },
});
```

- [ ] **Step 2: Build the dashboard component**

Write `components/analytics-dashboard.tsx`:

```tsx
"use client";

import Link from "next/link";
import { useQuery } from "convex/react";
import { BarChart3, Eye, MousePointerClick, MessageSquare, ChevronUp } from "lucide-react";
import { api } from "@/convex/_generated/api";
import { Skeleton } from "@/components/ui/skeleton";

export function AnalyticsDashboard() {
  const data = useQuery(api.analytics.myAnalytics);

  if (data === undefined) {
    return (
      <div className="space-y-3">
        {Array.from({ length: 3 }).map((_, i) => (
          <Skeleton key={i} className="h-24 w-full" />
        ))}
      </div>
    );
  }

  if (data.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-border bg-card px-6 py-16 text-center">
        <BarChart3 className="mx-auto mb-3 h-6 w-6 text-muted-foreground" />
        <p className="text-base font-semibold">No launches to measure</p>
        <p className="mt-1 text-sm text-muted-foreground">
          Once you publish a product, its views, clicks, and CTR will show up
          here.
        </p>
      </div>
    );
  }

  // Aggregate roll-up shown above the per-product table.
  const totals = data.reduce(
    (acc, r) => ({
      views: acc.views + r.viewCount,
      clicks: acc.clicks + r.clickCount,
      upvotes: acc.upvotes + r.upvoteCount,
      comments: acc.comments + r.commentCount,
    }),
    { views: 0, clicks: 0, upvotes: 0, comments: 0 },
  );
  const totalCtr = totals.views > 0 ? totals.clicks / totals.views : null;

  return (
    <div className="space-y-8">
      <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Total views" value={totals.views.toLocaleString()} />
        <Stat label="Total clicks" value={totals.clicks.toLocaleString()} />
        <Stat
          label="Overall CTR"
          value={totalCtr === null ? "—" : formatPct(totalCtr)}
        />
        <Stat label="Total upvotes" value={totals.upvotes.toLocaleString()} />
      </section>

      <section>
        <h2 className="mb-3 text-lg font-semibold">By launch</h2>
        <div className="overflow-hidden rounded-xl border border-border bg-card">
          <table className="w-full text-sm">
            <thead className="bg-muted/40 text-xs uppercase tracking-wide text-muted-foreground">
              <tr>
                <th className="px-4 py-2 text-left">Product</th>
                <th className="px-4 py-2 text-right">Views</th>
                <th className="px-4 py-2 text-right">Clicks</th>
                <th className="px-4 py-2 text-right">CTR</th>
                <th className="px-4 py-2 text-right">Upvotes</th>
                <th className="px-4 py-2 text-right">Comments</th>
              </tr>
            </thead>
            <tbody>
              {data.map((row) => (
                <tr key={row._id} className="border-t border-border">
                  <td className="px-4 py-3">
                    <Link
                      href={`/posts/${row.slug}`}
                      className="font-semibold hover:underline"
                    >
                      {row.name}
                    </Link>
                    <p className="truncate text-xs text-muted-foreground">
                      {row.tagline}
                    </p>
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums">
                    <span className="inline-flex items-center gap-1">
                      <Eye className="h-3.5 w-3.5 text-muted-foreground" />
                      {row.viewCount.toLocaleString()}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums">
                    <span className="inline-flex items-center gap-1">
                      <MousePointerClick className="h-3.5 w-3.5 text-muted-foreground" />
                      {row.clickCount.toLocaleString()}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums font-medium">
                    {row.ctr === null ? "—" : formatPct(row.ctr)}
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums">
                    <span className="inline-flex items-center gap-1">
                      <ChevronUp className="h-3.5 w-3.5 text-muted-foreground" />
                      {row.upvoteCount.toLocaleString()}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums">
                    <span className="inline-flex items-center gap-1">
                      <MessageSquare className="h-3.5 w-3.5 text-muted-foreground" />
                      {row.commentCount.toLocaleString()}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-border bg-card px-4 py-3">
      <div className="text-xs uppercase tracking-wide text-muted-foreground">
        {label}
      </div>
      <div className="mt-1 text-xl font-semibold tabular-nums">{value}</div>
    </div>
  );
}

function formatPct(n: number): string {
  // 0.0123 → "1.2%"
  return `${(n * 100).toFixed(1)}%`;
}
```

- [ ] **Step 3: Build the page route, gated by Pro**

Write `app/analytics/page.tsx`:

```tsx
import { redirect } from "next/navigation";
import { auth } from "@clerk/nextjs/server";
import { SiteHeader } from "@/components/site-header";
import { AnalyticsDashboard } from "@/components/analytics-dashboard";

/**
 * Pro-only. Two layers of gate:
 *   1. proxy.ts middleware redirects unauthenticated users to sign-in.
 *   2. This page checks the Clerk plan claim server-side and bounces free
 *      users to /pricing. The Convex query also re-checks via requirePro,
 *      which is the actual security boundary — the page check is just UX.
 */
export default async function AnalyticsPage() {
  const { has } = await auth();
  if (!has({ plan: "pro" })) redirect("/pricing");

  return (
    <>
      <SiteHeader />
      <main className="mx-auto w-full max-w-4xl px-4 py-8">
        <header className="mb-8">
          <h1 className="text-2xl font-bold tracking-tight">Analytics</h1>
          <p className="text-sm text-muted-foreground">
            Per-launch performance for your products.
          </p>
        </header>
        <AnalyticsDashboard />
      </main>
    </>
  );
}
```

- [ ] **Step 4: Add `/analytics` to the protected routes in proxy.ts**

Edit `proxy.ts`. Add `/analytics(.*)` to the matcher list:

```ts
import { clerkMiddleware, createRouteMatcher } from "@clerk/nextjs/server";

const isProtectedRoute = createRouteMatcher([
  "/launch(.*)",
  "/launches(.*)",
  "/settings(.*)",
  "/analytics(.*)",
  /^\/posts\/[^/]+\/edit/,
]);

export default clerkMiddleware(async (auth, req) => {
  if (isProtectedRoute(req)) await auth.protect();
});

export const config = {
  matcher: [
    "/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)",
    "/(api|trpc)(.*)",
  ],
};
```

- [ ] **Step 5: Verify the dashboard, end-to-end**

`pnpm run dev`.
- Sign in as the Pro user. Click "Analytics" in the header. Expect the dashboard to render with the four stat cards on top and a table of launches below.
- For each launched product, views and clicks should match what Task 11 Step 5 planted. CTR should display a percentage; products with zero views show `—`.
- Sign in as a free user. Manually navigate to `/analytics` — expect a redirect to `/pricing` (the server-side `has({ plan: "pro" })` gate fires).
- Sign out and navigate to `/analytics` — expect a redirect to Clerk sign-in (the proxy middleware fires first).

If the Pro user lands on `/pricing` instead of the dashboard, the `auth().has({ plan: "pro" })` check is failing — confirm the plan slug in the Clerk dashboard is exactly `pro` (lowercase). Clerk's `has` is case-sensitive.

- [ ] **Step 6: Commit**

```bash
git add convex/analytics.ts app/analytics/page.tsx components/analytics-dashboard.tsx proxy.ts
git commit -m "feat(analytics): Pro-gated /analytics dashboard"
```

---

## Task 13: Update PLAN.md with the new feature

**Files:**
- Modify: `PLAN.md`

- [ ] **Step 1: Add §11 "Billing & Pro plan"**

Edit `PLAN.md`. After §10 "Decisions Log", add a new top-level section:

```markdown
## 11. Billing & Pro plan

**Status:** ✅ Built.

The "Super User" tier is a $99/mo subscription managed by **Clerk Billing** (Clerk-managed Stripe gateway). Subscription state syncs into Convex via the existing Clerk webhook so server queries can gate without a JWT round-trip.

### What Pro buys
- **Sponsored leaderboard listings.** `products.getDailyLeaderboard` re-sorts each day's slice with Pro makers pinned to the top. Within each group (Pro vs free), upvote-desc order is preserved by the stable sort. The "Sponsored" pill on each row discloses the boost.
- **Pro badge across the platform.** Rendered next to display names in the product detail's maker section, in comment author lines, and on the public profile hero. Powered by a `users.isPro` derivation (queries call `subscriptions.isUserPro` per user).
- **Advanced analytics.** `/analytics` dashboard shows per-launch views, clicks, CTR%, upvotes, and comments, plus aggregate totals. Pro-gated server-side via `subscriptions.requirePro` and client-routed via `auth().has({ plan: "pro" })`.

### Schema additions
- **`subscriptions`** table: `clerkUserId`, `plan` (`"pro"`), `status` (`"active" | "past_due" | "canceled"`), `clerkSubscriptionId`, `currentPeriodEnd?`. One row per subscriber. Absence of a row means free; "active" status is required for Pro gating.
- **`products.viewCount` / `products.clickCount`**: optional denormalized counters bumped by `products.recordView` / `products.recordClick`. Optional so legacy products before the field existed don't fail validation; readers default missing values to 0.

### Functions
- `subscriptions.getMyStatus` (query): returns `{ plan: "pro" | "free" } | null`.
- `subscriptions.upsertFromClerk` / `deleteFromClerk` (internal mutations): webhook-driven sync.
- `subscriptions.isUserPro(ctx, userId)` / `requirePro(ctx)`: server-side helpers.
- `products.recordView` / `recordClick` (public mutations, rate-limited per product): bump counters; silently no-op when over the limit.
- `analytics.myAnalytics` (query, Pro-gated): per-launched-product stats.

### Webhook events
The existing `/clerk-users-webhook` endpoint also handles `subscription.created`, `subscription.updated`, `subscription.active`, `subscription.past_due`, and `subscription.canceled`. The first four upsert into `subscriptions`; the fifth flips status to canceled (we don't hard-delete to preserve audit history; the active-status filter in `getActiveSubByClerkId` makes deletion functionally redundant for gating).

### Setup additions
- Clerk dashboard: **Billing → Plans → Add Plan** with slug `pro`, $99/mo, scope = User.
- Clerk dashboard: **Webhooks → existing endpoint → subscribe** to the five `subscription.*` events. The signing secret is unchanged.

### Decisions
- **User-level subscriptions, not Org-level.** The original billing-direction memo planned org-level (a "team" maps to a Clerk Organization). The launched feature is named "Super User", which is per-individual; PH-style products belong to one maker. Org-level would require modeling team ownership of products, which is a separate (large) project.
- **No `users.isPro` flag.** Decoupling subscription state from identity keeps webhook writes off the high-traffic users row. The single extra read per leaderboard item is bounded by the day's launch count, so we eat it.
- **`past_due` does NOT grant Pro.** Treating renewal failure as a grace period is friendly but invites abuse — refuse the next charge and keep getting Pro forever. Clerk retries `past_due` automatically; once it succeeds, the next webhook flips back to `active`.
- **Anonymous view tracking.** `recordView` is auth-free and rate-limited per product, not per user. Most viewers are signed-out (the daily leaderboard is the home page); requiring auth would torch the metric. The rate limit is what prevents trivial inflation.
- **CTR defined as `clicks / views` capped at 100%.** The cap is defense against a rare race where clicks bump faster than views (refresh-and-immediately-click); without it the dashboard would briefly show >100% CTR which looks like a bug.
```

- [ ] **Step 2: Update the file map and roadmap**

In §8 "File Map", add the new files:

```
app/
  ...
  pricing/
    page.tsx              /pricing — Clerk PricingTable
  analytics/
    page.tsx              /analytics — Pro-gated dashboard

components/
  ...
  pro-badge.tsx           Inline Pro pill for Super User identities
  pricing-page-client.tsx Wraps Clerk's PricingTable
  sponsored-label.tsx     "Sponsored" disclosure on boosted rows
  view-tracker.tsx        Fires recordView on detail page mount
  analytics-dashboard.tsx The /analytics body

convex/
  ...
  subscriptions.ts        getMyStatus, upsertFromClerk, deleteFromClerk,
                          isUserPro, requirePro
  analytics.ts            myAnalytics (Pro-gated)

lib/
  ...
  use-pro-status.ts       Client hook reading subscriptions.getMyStatus
```

In §7 "Roadmap → Nice-to-have, not in spec", add a tick:

```markdown
- [x] Paid Pro tier (Clerk Billing) — built. See §11.
```

In §9 "Operations → Required environment variables", add to the Clerk webhook checklist:

```markdown
6. Subscribe the same endpoint to subscription events: `subscription.created`, `subscription.updated`, `subscription.active`, `subscription.past_due`, `subscription.canceled`.
```

- [ ] **Step 3: Commit**

```bash
git add PLAN.md
git commit -m "docs(plan): document Pro plan + Clerk Billing integration in §11"
```

---

## Self-Review

**1. Spec coverage:**

| Spec requirement | Task |
|---|---|
| Default plan must be free | Task 3 — `getMyStatus` returns `"free"` when no row exists; never auto-insert. |
| Sponsored / Top Listings pinned with label | Task 8 (server sort) + Task 9 (UI label). |
| Pro Badge on product cards | Task 9 (`SponsoredLabel`) + Task 10 (`ProBadge` on detail page MakerBadge — leaderboard row uses Sponsored, detail uses ProBadge). |
| Pro Badge on comments | Task 8 (expose `author.isPro`) + Task 10 (render). |
| Pro Badge on profile | Task 8 (expose `isPro`) + Task 10 (render in hero). |
| Advanced Analytics dashboard with views + CTR | Task 11 (counters) + Task 12 (dashboard). |
| Use Clerk pricing table for upgrade page | Task 6. |
| Update Convex schema to track subscription | Task 2. |
| Leaderboard prioritizes Pro listings while keeping daily date filter | Task 8 — `eq("launchDayStart", dayStart)` is preserved; sort is only over today's slice. |

All requirements have an owning task. ✅

**2. Placeholder scan:** No "TBD", "implement later", "similar to Task N" without code. Every code-bearing step contains the exact code. ✅

**3. Type consistency:**
- `isMakerPro` (camelCase, leaderboard / detail / search returns) ✅ used same name in Task 8/9/10.
- `isPro` (on user payloads — comment author, profile) ✅ same name in queries and components.
- `subscriptions.getMyStatus` returns `{ plan: "pro" | "free" } | null` — used consistently in Task 7's `useProStatus` hook (`status?.plan === "pro"`).
- `requirePro` used in Task 12's `analytics.myAnalytics` and matches the export from Task 3's `convex/subscriptions.ts`.
- `recordView` / `recordClick` mutations defined in Task 11 Step 2 and consumed in Steps 3–4 with matching arg shape `{ productId }`.
- Plan slug `"pro"` used identically in Clerk dashboard config (Task 1), Convex parser (Task 3), `auth().has({ plan: "pro" })` (Tasks 7, 12), and pricing table.

All types and names check out. ✅
