import { query } from "./_generated/server";
import { getCurrentUser } from "./users";
import { requirePro } from "./subscriptions";

export const myAnalytics = query({
  args: {},
  handler: async (ctx) => {
    // Ordering matters: requirePro throws if not signed in OR not Pro.
    // We then fetch the user inside the same request to scope the launches.
    await requirePro(ctx);
    const user = await getCurrentUser(ctx);
    // requirePro already threw if not signed in, so user is only null in a
    // narrow race where Convex hasn't received the user.created webhook yet.
    if (!user) throw new Error("User record not found");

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
