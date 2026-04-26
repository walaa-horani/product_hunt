import { v, Validator } from "convex/values";
import {
  internalMutation,
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import type { UserJSON } from "@clerk/backend";
import type { Doc } from "./_generated/dataModel";
import { isUserPro } from "./subscriptions";

const PROFILE_LIST_LIMIT = 50;
const MAX_BIO_LEN = 500;
const USER_SEARCH_LIMIT = 8;

export const current = query({
  args: {},
  handler: async (ctx) => getCurrentUser(ctx),
});

export const upsertFromClerk = internalMutation({
  args: { data: v.any() as Validator<UserJSON> },
  handler: async (ctx, { data }) => {
    // Only Clerk-owned fields. `bio` is user-editable in the app
    // and must not be clobbered by a webhook replay.
    const clerkFields = {
      email: primaryEmail(data),
      name: fullName(data),
      username: usernameFor(data),
      imageUrl: data.image_url,
    };

    const existing = await byClerkId(ctx, data.id);
    if (existing) {
      await ctx.db.patch(existing._id, clerkFields);
    } else {
      await ctx.db.insert("users", { clerkId: data.id, ...clerkFields });
    }
  },
});

export const deleteFromClerk = internalMutation({
  args: { clerkId: v.string() },
  handler: async (ctx, { clerkId }) => {
    const existing = await byClerkId(ctx, clerkId);
    if (existing) await ctx.db.delete(existing._id);
  },
});

export const updateMyProfile = mutation({
  args: { bio: v.string() },
  handler: async (ctx, { bio }) => {
    const user = await requireCurrentUser(ctx);
    const sanitized = sanitizeText(bio).trim();
    if (sanitized.length > MAX_BIO_LEN) {
      throw new Error(`Bio must be ${MAX_BIO_LEN} chars or fewer`);
    }
    // Empty string clears the bio (passing undefined to patch removes the field).
    await ctx.db.patch(user._id, {
      bio: sanitized.length > 0 ? sanitized : undefined,
    });
  },
});

export const search = query({
  args: { query: v.string() },
  handler: async (ctx, { query }) => {
    const trimmed = query.trim();
    if (trimmed.length < 1) return [];

    const viewer = await getCurrentUser(ctx);
    const matches = await ctx.db
      .query("users")
      .withSearchIndex("search_username", (q) => q.search("username", trimmed))
      // Over-fetch so the viewer-exclusion below still leaves a full page.
      .take(USER_SEARCH_LIMIT + 1);

    return matches
      .filter((u) => !viewer || u._id !== viewer._id)
      .slice(0, USER_SEARCH_LIMIT)
      .map((u) => ({
        _id: u._id,
        name: u.name,
        username: u.username,
        imageUrl: u.imageUrl,
      }));
  },
});

export const getByUsername = query({
  args: { username: v.string() },
  handler: async (ctx, { username }) => {
    // .first() (not .unique()) defends against the rare case where two
    // users share a fallback username before the Clerk webhook arrives
    // and overwrites with canonical values.
    const user = await ctx.db
      .query("users")
      .withIndex("by_username", (q) => q.eq("username", username))
      .first();
    if (!user) return null;

    const [launches, voteRows] = await Promise.all([
      ctx.db
        .query("products")
        // Public profile shows only launched products. Drafts and scheduled
        // launches are private to the maker — they manage them in /launches.
        .withIndex("by_maker_and_status", (q) =>
          q.eq("makerId", user._id).eq("status", "launched"),
        )
        .order("desc")
        .take(PROFILE_LIST_LIMIT),
      ctx.db
        .query("votes")
        .withIndex("by_user", (q) => q.eq("userId", user._id))
        .order("desc")
        .take(PROFILE_LIST_LIMIT),
    ]);

    // Resolve upvoted products; tolerate deleted ones.
    const upvotedProducts = await Promise.all(
      voteRows.map((v) => ctx.db.get(v.productId)),
    );

    const [launchSummaries, upvotedSummaries, isPro] = await Promise.all([
      Promise.all(launches.map((p) => productSummary(ctx, p))),
      Promise.all(
        upvotedProducts
          .filter((p): p is Doc<"products"> => p !== null)
          .map((p) => productSummary(ctx, p)),
      ),
      isUserPro(ctx, user._id),
    ]);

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
  },
});

async function productSummary(ctx: QueryCtx, p: Doc<"products">) {
  return {
    _id: p._id,
    slug: p.slug,
    name: p.name,
    tagline: p.tagline,
    category: p.category,
    upvoteCount: p.upvoteCount,
    commentCount: p.commentCount,
    thumbnailUrl: await ctx.storage.getUrl(p.thumbnailId),
  };
}

export async function getCurrentUser(
  ctx: QueryCtx,
): Promise<Doc<"users"> | null> {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) return null;
  return byClerkId(ctx, identity.subject);
}

export async function requireCurrentUser(
  ctx: MutationCtx,
): Promise<Doc<"users">> {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) throw new Error("Not signed in");

  const existing = await byClerkId(ctx, identity.subject);
  if (existing) return existing;

  // Lazy-create from the JWT claims. Covers two cases:
  //   1. The user existed in Clerk before the webhook was wired up.
  //   2. The race between Clerk's signup callback and the user.created
  //      webhook reaching Convex.
  // The webhook (upsertFromClerk) will overwrite these fallback values
  // with canonical Clerk data when it lands.
  const id = await ctx.db.insert("users", {
    clerkId: identity.subject,
    email: identity.email ?? "",
    name: fallbackName(identity),
    username: fallbackUsername(identity),
    imageUrl: identity.pictureUrl,
  });
  const created = await ctx.db.get(id);
  if (!created) throw new Error("Failed to create user record");
  return created;
}

async function byClerkId(ctx: QueryCtx, clerkId: string) {
  return ctx.db
    .query("users")
    .withIndex("by_clerk_id", (q) => q.eq("clerkId", clerkId))
    .unique();
}

function primaryEmail(data: UserJSON): string {
  const primary = data.email_addresses.find(
    (e) => e.id === data.primary_email_address_id,
  );
  return primary?.email_address ?? data.email_addresses[0]?.email_address ?? "";
}

function fullName(data: UserJSON): string {
  const parts = [data.first_name, data.last_name].filter(Boolean);
  return parts.length ? parts.join(" ") : usernameFor(data);
}

function usernameFor(data: UserJSON): string {
  return data.username ?? primaryEmail(data).split("@")[0] ?? data.id;
}

type Identity = NonNullable<
  Awaited<ReturnType<QueryCtx["auth"]["getUserIdentity"]>>
>;

function fallbackName(identity: Identity): string {
  if (identity.name) return identity.name;
  const parts = [identity.givenName, identity.familyName].filter(
    (p): p is string => Boolean(p),
  );
  if (parts.length) return parts.join(" ");
  if (identity.nickname) return identity.nickname;
  if (identity.email) return identity.email.split("@")[0];
  return "Anonymous";
}

function fallbackUsername(identity: Identity): string {
  return identity.nickname ?? identity.email?.split("@")[0] ?? identity.subject;
}

function sanitizeText(s: string): string {
  return s.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, "");
}
