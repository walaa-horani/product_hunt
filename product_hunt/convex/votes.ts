import { v } from "convex/values";
import { mutation } from "./_generated/server";
import { requireCurrentUser } from "./users";
import { rateLimiter } from "./rateLimits";

export const toggleUpvote = mutation({
  args: { productId: v.id("products") },
  handler: async (ctx, { productId }) => {
    const user = await requireCurrentUser(ctx);
    await rateLimiter.limit(ctx, "upvote", { key: user._id, throws: true });

    const product = await ctx.db.get(productId);
    if (!product) throw new Error("Product not found");

    const existing = await ctx.db
      .query("votes")
      .withIndex("by_user_and_product", (q) =>
        q.eq("userId", user._id).eq("productId", productId),
      )
      .unique();

    // Both writes land in one transaction, so the denormalized counter
    // on `products` cannot drift from the `votes` rows. Convex's
    // serializable OCC also makes this safe under concurrent toggles —
    // a second simultaneous call sees the first's insert on retry, so
    // double-voting via parallel API calls is impossible.
    if (existing) {
      await ctx.db.delete(existing._id);
      await ctx.db.patch(productId, { upvoteCount: product.upvoteCount - 1 });
      return { voted: false, count: product.upvoteCount - 1 };
    }

    await ctx.db.insert("votes", { userId: user._id, productId });
    await ctx.db.patch(productId, { upvoteCount: product.upvoteCount + 1 });
    return { voted: true, count: product.upvoteCount + 1 };
  },
});
