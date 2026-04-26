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
  // .first() (not .unique()) defends against the rare case where two
  // subscriptions rows share a clerkUserId — Convex has no unique-index
  // modifier, so the read path stays fault-tolerant. Mirrors the pattern
  // in users.ts:getByUsername. The mutation path in upsertFromClerk keeps
  // .unique() because a duplicate there is genuinely broken state worth
  // surfacing.
  const sub = await ctx.db
    .query("subscriptions")
    .withIndex("by_clerk_user_id", (q) => q.eq("clerkUserId", clerkUserId))
    .first();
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
    if (!parsed) return;
    if (!parsed.isProPlan) return;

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
    // Mirror the upsertFromClerk guard: only act on Pro-plan events. When
    // additional tiers are added, a cancellation of a non-Pro tier must NOT
    // kill the user's Pro row if they're subscribed to both. Today this is
    // inert (single tier) — the guard is here for future-proofing.
    if (!parsed.isProPlan) return;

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

  // Clerk subscription payloads put the user_id inside `payer`, not at
  // top level. For org-level subs the payer carries an organization_id
  // and an empty user_id — we only support user-level here, so we require
  // a non-empty user_id string.
  const payer =
    typeof data.payer === "object" && data.payer !== null
      ? (data.payer as Record<string, unknown>)
      : undefined;
  const clerkUserId =
    typeof payer?.user_id === "string" && payer.user_id.length > 0
      ? payer.user_id
      : undefined;
  if (!clerkUserId) return null;

  const clerkSubscriptionId =
    typeof data.id === "string" ? data.id : undefined;
  if (!clerkSubscriptionId) return null;

  const status = normalizeStatus(data.status);
  if (!status) return null;

  // Clerk emits per-item `period_end` on the active subscription_item rather
  // than a top-level `current_period_end`. Pull the soonest period_end from
  // any active Pro item (typically only one is active at a time).
  const items = Array.isArray(data.items) ? data.items : [];
  const isProPlan = items.some((item) => {
    if (typeof item !== "object" || item === null) return false;
    const plan = (item as Record<string, unknown>).plan;
    if (typeof plan !== "object" || plan === null) return false;
    return (plan as Record<string, unknown>).slug === "pro";
  });
  const activeProPeriodEnds = items.flatMap((item) => {
    if (typeof item !== "object" || item === null) return [];
    const itemRec = item as Record<string, unknown>;
    if (itemRec.status !== "active") return [];
    const plan = itemRec.plan as Record<string, unknown> | undefined;
    if (plan?.slug !== "pro") return [];
    return typeof itemRec.period_end === "number" ? [itemRec.period_end] : [];
  });
  const currentPeriodEnd =
    activeProPeriodEnds.length > 0 ? Math.min(...activeProPeriodEnds) : undefined;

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
