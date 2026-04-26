import { v } from "convex/values";
import {
  internalMutation,
  mutation,
  query,
  type MutationCtx,
} from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { getCurrentUser, requireCurrentUser } from "./users";

const LIST_LIMIT = 50;

export const list = query({
  args: {},
  handler: async (ctx) => {
    const viewer = await getCurrentUser(ctx);
    if (!viewer) return [];

    const rows = await ctx.db
      .query("notifications")
      .withIndex("by_user", (q) => q.eq("userId", viewer._id))
      .order("desc")
      .take(LIST_LIMIT);

    // Batch-load actors (likely heavy overlap — many notifications per
    // commenter) and products. Tolerate orphans (deleted product/comment)
    // by filtering them out at the end.
    const actorIds = unique(rows.map((r) => r.actorId));
    const productIds = unique(rows.map((r) => r.productId));
    const [actors, products] = await Promise.all([
      Promise.all(actorIds.map((id) => ctx.db.get(id))),
      Promise.all(productIds.map((id) => ctx.db.get(id))),
    ]);
    const actorById = new Map(
      actors.filter((u): u is Doc<"users"> => u !== null).map((u) => [u._id, u]),
    );
    const productById = new Map(
      products
        .filter((p): p is Doc<"products"> => p !== null)
        .map((p) => [p._id, p]),
    );

    return rows
      .map((r) => {
        const actor = actorById.get(r.actorId);
        const product = productById.get(r.productId);
        if (!actor || !product) return null;
        return {
          _id: r._id,
          _creationTime: r._creationTime,
          type: r.type,
          readAt: r.readAt,
          actor: {
            _id: actor._id,
            name: actor.name,
            username: actor.username,
            imageUrl: actor.imageUrl,
          },
          product: {
            _id: product._id,
            name: product.name,
            slug: product.slug,
          },
          commentId: r.commentId,
        };
      })
      .filter((n): n is NonNullable<typeof n> => n !== null);
  },
});

export const unreadCount = query({
  args: {},
  handler: async (ctx) => {
    const viewer = await getCurrentUser(ctx);
    if (!viewer) return 0;
    // Compound index seeks straight to (viewer, readAt=undefined) — no scan
    // of read items.
    const rows = await ctx.db
      .query("notifications")
      .withIndex("by_user_and_read", (q) =>
        q.eq("userId", viewer._id).eq("readAt", undefined),
      )
      .collect();
    return rows.length;
  },
});

export const markRead = mutation({
  args: { id: v.id("notifications") },
  handler: async (ctx, { id }) => {
    const user = await requireCurrentUser(ctx);
    const note = await ctx.db.get(id);
    if (!note) return;
    // Authorization: only the recipient can dismiss their own notifications.
    if (note.userId !== user._id) {
      throw new Error("Forbidden: not your notification");
    }
    if (note.readAt !== undefined) return;
    await ctx.db.patch(id, { readAt: Date.now() });
  },
});

export const markAllRead = mutation({
  args: {},
  handler: async (ctx) => {
    const user = await requireCurrentUser(ctx);
    const now = Date.now();
    const unread = await ctx.db
      .query("notifications")
      .withIndex("by_user_and_read", (q) =>
        q.eq("userId", user._id).eq("readAt", undefined),
      )
      .collect();
    for (const n of unread) await ctx.db.patch(n._id, { readAt: now });
  },
});

// Internal helpers consumed by other modules. Not exported as a Convex
// function — these run inline inside other mutations so the notification
// write happens in the same transaction as the source event.

export async function notify(
  ctx: MutationCtx,
  args: {
    userId: Id<"users">;
    actorId: Id<"users">;
    type: "comment" | "reply" | "co_maker";
    productId: Id<"products">;
    commentId?: Id<"comments">;
  },
): Promise<void> {
  // Never notify yourself about your own action.
  if (args.userId === args.actorId) return;
  await ctx.db.insert("notifications", args);
}

export async function deleteNotificationsForProduct(
  ctx: MutationCtx,
  productId: Id<"products">,
): Promise<void> {
  const rows = await ctx.db
    .query("notifications")
    .withIndex("by_product", (q) => q.eq("productId", productId))
    .collect();
  for (const n of rows) await ctx.db.delete(n._id);
}

// We deliberately do NOT cascade on comment delete: a "reply" notification
// referencing a now-deleted comment is harmless because clicking still
// lands on the product page. Adding a by_comment index just for this
// rarely-run path isn't worth the write-amplification cost on every
// notification insert.

// Internal repair surface: lets the integrity cron sweep orphaned
// notifications (deleted product or actor). Mirrors integrity.ts pattern.
export const sweepOrphans = internalMutation({
  args: {},
  handler: async (ctx) => {
    const all = await ctx.db.query("notifications").collect();
    let removed = 0;
    for (const n of all) {
      const [product, actor] = await Promise.all([
        ctx.db.get(n.productId),
        ctx.db.get(n.actorId),
      ]);
      if (!product || !actor) {
        await ctx.db.delete(n._id);
        removed++;
      }
    }
    return { removed };
  },
});

function unique<T>(arr: T[]): T[] {
  return Array.from(new Set(arr));
}
