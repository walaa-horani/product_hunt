import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { requireCurrentUser } from "./users";
import { isUserPro } from "./subscriptions";
import { rateLimiter } from "./rateLimits";
import { notify } from "./notifications";

const MAX_COMMENT_LEN = 2000;

export const listByProduct = query({
  args: { productId: v.id("products") },
  handler: async (ctx, { productId }) => {
    const comments = await ctx.db
      .query("comments")
      .withIndex("by_product", (q) => q.eq("productId", productId))
      .order("asc")
      .collect();

    // Batch-load authors so rendering N comments doesn't fan out to N reads.
    const uniqueUserIds = Array.from(new Set(comments.map((c) => c.userId)));
    const users = await Promise.all(uniqueUserIds.map((id) => ctx.db.get(id)));
    const userById = new Map(
      users.filter((u) => u !== null).map((u) => [u!._id, u!]),
    );

    // Batch-check Pro status per unique author — one lookup per author, not
    // per comment, matching the batch pattern used for userById above.
    const pros = await Promise.all(
      uniqueUserIds.map((id) => isUserPro(ctx, id)),
    );
    const proById = new Map(uniqueUserIds.map((id, i) => [id, pros[i]]));

    return comments.map((c) => {
      const author = userById.get(c.userId);
      return {
        _id: c._id,
        _creationTime: c._creationTime,
        parentId: c.parentId ?? null,
        content: c.content,
        userId: c.userId,
        author: author
          ? {
              _id: author._id,
              name: author.name,
              username: author.username,
              imageUrl: author.imageUrl,
              isPro: proById.get(c.userId) ?? false,
            }
          : null,
      };
    });
  },
});

export const create = mutation({
  args: {
    productId: v.id("products"),
    parentId: v.optional(v.id("comments")),
    content: v.string(),
  },
  handler: async (ctx, { productId, parentId, content }) => {
    const user = await requireCurrentUser(ctx);
    await rateLimiter.limit(ctx, "createComment", {
      key: user._id,
      throws: true,
    });

    const trimmed = sanitizeText(content).trim();
    if (trimmed.length === 0) throw new Error("Comment cannot be empty");
    if (trimmed.length > MAX_COMMENT_LEN) {
      throw new Error(`Comment must be ${MAX_COMMENT_LEN} chars or fewer`);
    }

    const product = await ctx.db.get(productId);
    if (!product) throw new Error("Product not found");

    // Enforce a 2-level thread: if replying to a reply, re-parent to
    // the top-level comment so the UI never has to render deep nesting.
    let normalizedParentId: Id<"comments"> | undefined = parentId;
    if (parentId) {
      const parent = await ctx.db.get(parentId);
      if (!parent) throw new Error("Parent comment not found");
      if (parent.productId !== productId) {
        throw new Error("Parent belongs to a different product");
      }
      if (parent.parentId) normalizedParentId = parent.parentId;
    }

    const commentId = await ctx.db.insert("comments", {
      productId,
      userId: user._id,
      parentId: normalizedParentId,
      content: trimmed,
    });

    await ctx.db.patch(productId, {
      commentCount: product.commentCount + 1,
    });

    // Notification fan-out. `notify` no-ops when actor === recipient.
    if (normalizedParentId) {
      // Reply: tell the parent comment's author. (We re-load via the
      // normalized id so re-parented replies notify the top-level author,
      // which is correct — it's their thread.)
      const parent = await ctx.db.get(normalizedParentId);
      if (parent) {
        await notify(ctx, {
          userId: parent.userId,
          actorId: user._id,
          type: "reply",
          productId,
          commentId,
        });
      }
    } else {
      // Top-level comment: tell the product's maker.
      await notify(ctx, {
        userId: product.makerId,
        actorId: user._id,
        type: "comment",
        productId,
        commentId,
      });
    }
  },
});

export const remove = mutation({
  args: { commentId: v.id("comments") },
  handler: async (ctx, { commentId }) => {
    const user = await requireCurrentUser(ctx);
    const comment = await ctx.db.get(commentId);
    if (!comment) throw new Error("Comment not found");
    if (comment.userId !== user._id) {
      throw new Error("Forbidden: only the author can delete this comment");
    }

    // Cascade: deleting a top-level comment also drops its replies.
    const replies = await ctx.db
      .query("comments")
      .withIndex("by_parent", (q) => q.eq("parentId", commentId))
      .collect();

    for (const r of replies) await ctx.db.delete(r._id);
    await ctx.db.delete(commentId);

    const product = await ctx.db.get(comment.productId);
    if (product) {
      const newCount = Math.max(0, product.commentCount - (1 + replies.length));
      await ctx.db.patch(comment.productId, { commentCount: newCount });
    }
  },
});

function sanitizeText(s: string): string {
  return s.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, "");
}
