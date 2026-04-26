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
    // we add tiers. The single-member v.union (rather than v.literal("pro"))
    // is intentional — adding a tier requires an explicit widen here, not a
    // free-text change. Do not "simplify" this back to v.literal.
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
