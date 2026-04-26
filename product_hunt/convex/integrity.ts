import { internalMutation, internalQuery } from "./_generated/server";

// Internal-only auditors and operational tasks. Invoked from the Convex
// CLI/dashboard or scheduled via convex/crons.ts. Never exposed to clients.
//
//   pnpm exec convex run integrity:auditUpvoteCounts
//   pnpm exec convex run integrity:repairUpvoteCounts
//   pnpm exec convex run integrity:auditCommentCounts
//   pnpm exec convex run integrity:repairCommentCounts
//   pnpm exec convex run integrity:dailyIntegrityCheck
//   pnpm exec convex run integrity:sweepOrphanStorage
//
// In normal operation the counters cannot drift because the vote and
// comment mutations write the row and the counter inside the same
// transaction. The audit/repair functions exist to catch drift introduced
// by manual writes via the Convex dashboard, schema migrations, or
// future bugs. The sweep handles storage objects from failed/abandoned
// uploads — `products.remove` already cascades successful deletes.

const ORPHAN_GRACE_MS = 6 * 60 * 60 * 1000;

export const auditUpvoteCounts = internalQuery({
  args: {},
  handler: async (ctx) => {
    const products = await ctx.db.query("products").collect();
    const drift: Array<{
      productId: string;
      slug: string;
      stored: number;
      actual: number;
      delta: number;
    }> = [];

    for (const p of products) {
      const votes = await ctx.db
        .query("votes")
        .withIndex("by_product", (q) => q.eq("productId", p._id))
        .collect();
      if (votes.length !== p.upvoteCount) {
        drift.push({
          productId: p._id,
          slug: p.slug,
          stored: p.upvoteCount,
          actual: votes.length,
          delta: votes.length - p.upvoteCount,
        });
      }
    }
    return { totalProducts: products.length, drift };
  },
});

export const repairUpvoteCounts = internalMutation({
  args: {},
  handler: async (ctx) => {
    const products = await ctx.db.query("products").collect();
    let fixed = 0;
    for (const p of products) {
      const votes = await ctx.db
        .query("votes")
        .withIndex("by_product", (q) => q.eq("productId", p._id))
        .collect();
      if (votes.length !== p.upvoteCount) {
        await ctx.db.patch(p._id, { upvoteCount: votes.length });
        fixed++;
      }
    }
    return { totalProducts: products.length, fixed };
  },
});

export const auditCommentCounts = internalQuery({
  args: {},
  handler: async (ctx) => {
    const products = await ctx.db.query("products").collect();
    const drift: Array<{
      productId: string;
      slug: string;
      stored: number;
      actual: number;
      delta: number;
    }> = [];

    for (const p of products) {
      const comments = await ctx.db
        .query("comments")
        .withIndex("by_product", (q) => q.eq("productId", p._id))
        .collect();
      if (comments.length !== p.commentCount) {
        drift.push({
          productId: p._id,
          slug: p.slug,
          stored: p.commentCount,
          actual: comments.length,
          delta: comments.length - p.commentCount,
        });
      }
    }
    return { totalProducts: products.length, drift };
  },
});

export const repairCommentCounts = internalMutation({
  args: {},
  handler: async (ctx) => {
    const products = await ctx.db.query("products").collect();
    let fixed = 0;
    for (const p of products) {
      const comments = await ctx.db
        .query("comments")
        .withIndex("by_product", (q) => q.eq("productId", p._id))
        .collect();
      if (comments.length !== p.commentCount) {
        await ctx.db.patch(p._id, { commentCount: comments.length });
        fixed++;
      }
    }
    return { totalProducts: products.length, fixed };
  },
});

/**
 * Combined audit + repair pass scheduled by `convex/crons.ts` daily.
 * Logs each drift before repairing so operators can see *that* drift
 * happened (which would imply a real bug) instead of silently masking it.
 */
export const dailyIntegrityCheck = internalMutation({
  args: {},
  handler: async (ctx) => {
    let upvotesFixed = 0;
    let commentsFixed = 0;

    const products = await ctx.db.query("products").collect();
    for (const p of products) {
      const [votes, comments] = await Promise.all([
        ctx.db
          .query("votes")
          .withIndex("by_product", (q) => q.eq("productId", p._id))
          .collect(),
        ctx.db
          .query("comments")
          .withIndex("by_product", (q) => q.eq("productId", p._id))
          .collect(),
      ]);

      const patch: { upvoteCount?: number; commentCount?: number } = {};
      if (votes.length !== p.upvoteCount) {
        patch.upvoteCount = votes.length;
        upvotesFixed++;
      }
      if (comments.length !== p.commentCount) {
        patch.commentCount = comments.length;
        commentsFixed++;
      }
      if (patch.upvoteCount !== undefined || patch.commentCount !== undefined) {
        console.warn("counter drift repaired", {
          productId: p._id,
          slug: p.slug,
          ...patch,
          previousUpvoteCount: p.upvoteCount,
          previousCommentCount: p.commentCount,
        });
        await ctx.db.patch(p._id, patch);
      }
    }
    return { totalProducts: products.length, upvotesFixed, commentsFixed };
  },
});

/**
 * Deletes storage objects older than the grace window that aren't
 * referenced by any product. Catches:
 *   - Uploads where the user closed the tab before submitting the form.
 *   - Uploads accepted by storage but rejected by `products.create`
 *     (e.g. validation error after a successful PUT).
 * Successful product deletes are already cascaded by `products.remove`,
 * so this is purely an orphan-cleanup pass.
 */
export const sweepOrphanStorage = internalMutation({
  args: {},
  handler: async (ctx) => {
    const cutoff = Date.now() - ORPHAN_GRACE_MS;

    const allStorage = await ctx.db.system.query("_storage").collect();
    const oldEnough = allStorage.filter((s) => s._creationTime < cutoff);
    if (oldEnough.length === 0) {
      return { totalScanned: 0, deleted: 0 };
    }

    // Build the in-use set from `products` rows.
    const products = await ctx.db.query("products").collect();
    const inUse = new Set<string>();
    for (const p of products) {
      inUse.add(p.thumbnailId);
      for (const g of p.galleryIds) inUse.add(g);
    }

    let deleted = 0;
    for (const obj of oldEnough) {
      if (!inUse.has(obj._id)) {
        await ctx.storage.delete(obj._id);
        deleted++;
      }
    }
    if (deleted > 0) {
      console.warn("orphan storage swept", {
        deleted,
        scanned: oldEnough.length,
      });
    }
    return { totalScanned: oldEnough.length, deleted };
  },
});
