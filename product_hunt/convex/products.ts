import { v } from "convex/values";
import { mutation, query, QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { getCurrentUser, requireCurrentUser } from "./users";
import { isUserPro } from "./subscriptions";
import { rateLimiter } from "./rateLimits";
import { deleteNotificationsForProduct, notify } from "./notifications";

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const ALLOWED_IMAGE_TYPES = [
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
];
const MAX_GALLERY_IMAGES = 6;
const MIN_DESCRIPTION_LEN = 10;
const MAX_DESCRIPTION_LEN = 2000;
const MAX_TAGLINE_LEN = 140;
const MAX_NAME_LEN = 80;
const MAX_CATEGORY_LEN = 40;
const MAX_CO_MAKERS = 4;
// Sentinel for products without a real launch day (drafts). Predates the
// epoch so it never matches `eq("launchDayStart", today)` on any day's
// leaderboard query — index seek excludes it for free.
const DRAFT_LAUNCH_DAY = 0;
// Cap on how far ahead a launch can be scheduled. Long enough for a real
// product launch sequence; short enough to keep stale drafts from sitting
// scheduled for years.
const MAX_SCHEDULE_DAYS_AHEAD = 60;

export const generateUploadUrl = mutation({
  args: {},
  handler: async (ctx) => {
    await requireCurrentUser(ctx);
    return ctx.storage.generateUploadUrl();
  },
});

export const create = mutation({
  args: {
    name: v.string(),
    tagline: v.string(),
    description: v.string(),
    url: v.string(),
    category: v.string(),
    thumbnailId: v.id("_storage"),
    galleryIds: v.array(v.id("_storage")),
    coMakerIds: v.array(v.id("users")),
    status: v.optional(
      v.union(
        v.literal("draft"),
        v.literal("scheduled"),
        v.literal("launched"),
      ),
    ),
    // Required when status === "scheduled"; ignored otherwise. UTC ms.
    scheduledFor: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const user = await requireCurrentUser(ctx);
    // Rate limit applies even to drafts: bots could otherwise hammer create
    // by setting status: "draft" to bypass the per-hour cap.
    await rateLimiter.limit(ctx, "createProduct", {
      key: user._id,
      throws: true,
    });

    const status = args.status ?? "launched";
    const launchDayStart = resolveLaunchDay(status, args.scheduledFor);

    const name = boundedText(args.name, "Name", 2, MAX_NAME_LEN);
    const tagline = boundedText(args.tagline, "Tagline", 1, MAX_TAGLINE_LEN);
    const description = boundedText(
      args.description,
      "Description",
      MIN_DESCRIPTION_LEN,
      MAX_DESCRIPTION_LEN,
    );
    const category = boundedText(args.category, "Category", 1, MAX_CATEGORY_LEN);
    const url = normalizeHttpUrl(args.url);

    if (args.galleryIds.length > MAX_GALLERY_IMAGES) {
      throw new Error(`Gallery is limited to ${MAX_GALLERY_IMAGES} images`);
    }
    await validateImage(ctx, args.thumbnailId);
    for (const id of args.galleryIds) await validateImage(ctx, id);

    const slug = await uniqueSlug(ctx, name);
    const coMakerIds = await sanitizeCoMakerIds(ctx, args.coMakerIds, user._id);

    const id = await ctx.db.insert("products", {
      name,
      slug,
      tagline,
      description,
      url,
      category,
      thumbnailId: args.thumbnailId,
      galleryIds: args.galleryIds,
      makerId: user._id,
      coMakerIds,
      launchDayStart,
      upvoteCount: 0,
      commentCount: 0,
      status,
    });

    // Co-makers are only notified once the product is actually live.
    // For drafts/scheduled, the notification fan-out happens at publish().
    if (status === "launched") {
      for (const coMakerId of coMakerIds) {
        await notify(ctx, {
          userId: coMakerId,
          actorId: user._id,
          type: "co_maker",
          productId: id,
        });
      }
    }

    return { id, slug };
  },
});

export const publish = mutation({
  args: { productId: v.id("products") },
  handler: async (ctx, { productId }) => {
    const user = await requireCurrentUser(ctx);
    const product = await ctx.db.get(productId);
    if (!product) throw new Error("Product not found");
    if (product.makerId !== user._id) {
      throw new Error("Forbidden: only the maker can publish this product");
    }
    if (product.status === "launched") {
      // Idempotent — re-clicking publish on an already-live product is a no-op.
      return;
    }

    await ctx.db.patch(productId, {
      status: "launched",
      // Reset the launch day to "now" so this lands on today's leaderboard,
      // even if the original schedule was for a different day.
      launchDayStart: utcDayStart(Date.now()),
    });

    // Fire the co-maker notifications that were skipped at draft creation.
    for (const coMakerId of product.coMakerIds) {
      await notify(ctx, {
        userId: coMakerId,
        actorId: user._id,
        type: "co_maker",
        productId,
      });
    }
  },
});

export const update = mutation({
  args: {
    productId: v.id("products"),
    name: v.optional(v.string()),
    tagline: v.optional(v.string()),
    description: v.optional(v.string()),
    url: v.optional(v.string()),
    category: v.optional(v.string()),
    coMakerIds: v.optional(v.array(v.id("users"))),
    // Image edits are only permitted while the product is unpublished.
    // Once launched, the thumbnail and gallery are immutable so existing
    // upvoters / commenters don't see the product change underneath them.
    thumbnailId: v.optional(v.id("_storage")),
    galleryIds: v.optional(v.array(v.id("_storage"))),
    // Reschedule a scheduled product. Requires status === "scheduled".
    scheduledFor: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const user = await requireCurrentUser(ctx);
    const product = await ctx.db.get(args.productId);
    if (!product) throw new Error("Product not found");
    if (product.makerId !== user._id) {
      // Authorization is enforced server-side; never trust client UI.
      throw new Error("Forbidden: only the maker can edit this product");
    }

    const isUnpublished = product.status !== "launched";
    if (
      !isUnpublished &&
      (args.thumbnailId !== undefined || args.galleryIds !== undefined)
    ) {
      throw new Error(
        "Images are immutable after launch. Edit before publishing.",
      );
    }
    if (args.scheduledFor !== undefined && product.status !== "scheduled") {
      throw new Error("Only scheduled products can be rescheduled");
    }

    const patch: Partial<Doc<"products">> = {};
    if (args.name !== undefined) {
      patch.name = boundedText(args.name, "Name", 2, MAX_NAME_LEN);
    }
    if (args.tagline !== undefined) {
      patch.tagline = boundedText(args.tagline, "Tagline", 1, MAX_TAGLINE_LEN);
    }
    if (args.description !== undefined) {
      patch.description = boundedText(
        args.description,
        "Description",
        MIN_DESCRIPTION_LEN,
        MAX_DESCRIPTION_LEN,
      );
    }
    if (args.url !== undefined) {
      patch.url = normalizeHttpUrl(args.url);
    }
    if (args.category !== undefined) {
      patch.category = boundedText(
        args.category,
        "Category",
        1,
        MAX_CATEGORY_LEN,
      );
    }
    if (args.coMakerIds !== undefined) {
      patch.coMakerIds = await sanitizeCoMakerIds(
        ctx,
        args.coMakerIds,
        user._id,
      );
    }
    if (args.thumbnailId !== undefined) {
      await validateImage(ctx, args.thumbnailId);
      // Free the previous thumbnail so we don't accumulate orphan storage.
      if (args.thumbnailId !== product.thumbnailId) {
        await ctx.storage.delete(product.thumbnailId);
      }
      patch.thumbnailId = args.thumbnailId;
    }
    if (args.galleryIds !== undefined) {
      if (args.galleryIds.length > MAX_GALLERY_IMAGES) {
        throw new Error(`Gallery is limited to ${MAX_GALLERY_IMAGES} images`);
      }
      for (const id of args.galleryIds) await validateImage(ctx, id);
      // Delete any gallery images the maker dropped from the new set.
      const keptSet = new Set(args.galleryIds);
      for (const oldId of product.galleryIds) {
        if (!keptSet.has(oldId)) await ctx.storage.delete(oldId);
      }
      patch.galleryIds = args.galleryIds;
    }
    if (args.scheduledFor !== undefined) {
      patch.launchDayStart = resolveLaunchDay("scheduled", args.scheduledFor);
    }

    if (Object.keys(patch).length === 0) return;
    await ctx.db.patch(args.productId, patch);
    // Slug is intentionally immutable: existing links must not break.
  },
});

export const remove = mutation({
  args: { productId: v.id("products") },
  handler: async (ctx, { productId }) => {
    const user = await requireCurrentUser(ctx);
    const product = await ctx.db.get(productId);
    if (!product) throw new Error("Product not found");
    if (product.makerId !== user._id) {
      throw new Error("Forbidden: only the maker can delete this product");
    }

    // Cascade. For products at our scale (≤ a few hundred votes/comments
    // each) this fits in one mutation. If a product ever balloons, move
    // the cascade into a scheduled internal action.
    const votes = await ctx.db
      .query("votes")
      .withIndex("by_product", (q) => q.eq("productId", productId))
      .collect();
    for (const v of votes) await ctx.db.delete(v._id);

    const comments = await ctx.db
      .query("comments")
      .withIndex("by_product", (q) => q.eq("productId", productId))
      .collect();
    for (const c of comments) await ctx.db.delete(c._id);

    await ctx.storage.delete(product.thumbnailId);
    for (const id of product.galleryIds) await ctx.storage.delete(id);

    // Drop notifications referencing this product before the row is gone,
    // so the by_product index lookup still resolves.
    await deleteNotificationsForProduct(ctx, productId);

    await ctx.db.delete(productId);
  },
});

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

const SEARCH_RESULT_LIMIT = 50;

export const searchAndFilter = query({
  args: {
    query: v.optional(v.string()),
    category: v.optional(v.string()),
  },
  handler: async (ctx, { query, category }) => {
    const trimmed = query?.trim() ?? "";
    const cat = category?.trim() || undefined;
    if (trimmed.length === 0 && !cat) return [];

    const raw =
      trimmed.length > 0
        ? await ctx.db
            .query("products")
            // Search index ranks by relevance; category narrows the
            // candidate set inside the index, no in-memory filter.
            .withSearchIndex("search_name", (q) => {
              const search = q.search("name", trimmed);
              return cat ? search.eq("category", cat) : search;
            })
            // Over-fetch so the launched-only filter still leaves a full page.
            .take(SEARCH_RESULT_LIMIT * 2)
        : await ctx.db
            .query("products")
            // Category-only path: compound index on (category, upvoteCount)
            // gives upvote-desc ranking with no sort.
            .withIndex("by_category_and_upvotes", (q) =>
              q.eq("category", cat as string),
            )
            .order("desc")
            .take(SEARCH_RESULT_LIMIT * 2);

    // Drafts and scheduled products are not publicly browseable.
    const products = raw
      .filter((p) => p.status === "launched")
      .slice(0, SEARCH_RESULT_LIMIT);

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

    annotated.sort((a, b) =>
      a.isMakerPro !== b.isMakerPro ? (a.isMakerPro ? -1 : 1) : 0,
    );

    return annotated;
  },
});

export const listMine = query({
  args: {},
  handler: async (ctx) => {
    const viewer = await getCurrentUser(ctx);
    if (!viewer) return null;

    const all = await ctx.db
      .query("products")
      .withIndex("by_maker", (q) => q.eq("makerId", viewer._id))
      .order("desc")
      .take(100);

    const summaries = await Promise.all(
      all.map(async (p) => ({
        _id: p._id,
        slug: p.slug,
        name: p.name,
        tagline: p.tagline,
        category: p.category,
        status: p.status,
        launchDayStart: p.launchDayStart,
        upvoteCount: p.upvoteCount,
        commentCount: p.commentCount,
        thumbnailUrl: await ctx.storage.getUrl(p.thumbnailId),
      })),
    );

    return {
      drafts: summaries.filter((p) => p.status === "draft"),
      scheduled: summaries.filter((p) => p.status === "scheduled"),
      launched: summaries.filter((p) => p.status === "launched"),
    };
  },
});

export const getBySlug = query({
  args: { slug: v.string() },
  handler: async (ctx, { slug }) => {
    const product = await ctx.db
      .query("products")
      .withIndex("by_slug", (q) => q.eq("slug", slug))
      .unique();
    if (!product) return null;

    const viewer = await getCurrentUser(ctx);
    // Drafts and scheduled products are private to their maker. Returning
    // null here makes the page render notFound() exactly the same as a
    // genuinely missing slug — no information leak about whether a draft
    // with that name exists.
    if (product.status !== "launched" && viewer?._id !== product.makerId) {
      return null;
    }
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

    return {
      _id: product._id,
      slug: product.slug,
      name: product.name,
      tagline: product.tagline,
      description: product.description,
      url: product.url,
      category: product.category,
      status: product.status,
      // launchDayStart is meaningful only for "scheduled" — the edit form
      // uses it to seed the date picker. 0 / past values are fine for
      // drafts/launched (the form ignores them).
      launchDayStart: product.launchDayStart,
      // Storage IDs are not sensitive (URLs already expose them). Only the
      // edit form consumes them, but exposing in the public payload keeps
      // the query surface to one.
      thumbnailId: product.thumbnailId,
      thumbnailUrl,
      galleryIds: product.galleryIds,
      galleryUrls: galleryUrls.filter((u): u is string => u !== null),
      upvoteCount: product.upvoteCount,
      commentCount: product.commentCount,
      hasVoted,
      isMakerPro,
      createdAt: product._creationTime,
      maker: maker ? makerBlurb(maker) : null,
      coMakers: coMakers
        .filter((m): m is Doc<"users"> => m !== null)
        .map(makerBlurb),
    };
  },
});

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

function makerBlurb(u: Doc<"users">) {
  return {
    _id: u._id,
    name: u.name,
    username: u.username,
    imageUrl: u.imageUrl,
  };
}

async function sanitizeCoMakerIds(
  ctx: QueryCtx,
  raw: Id<"users">[],
  makerId: Id<"users">,
): Promise<Id<"users">[]> {
  // Dedupe and exclude the maker so the cap counts only "other" people.
  const seen = new Set<Id<"users">>();
  const candidates: Id<"users">[] = [];
  for (const id of raw) {
    if (id === makerId || seen.has(id)) continue;
    seen.add(id);
    candidates.push(id);
  }
  if (candidates.length > MAX_CO_MAKERS) {
    throw new Error(`Tag at most ${MAX_CO_MAKERS} co-makers`);
  }
  // Validate every id resolves: defends against IDs forged or copied from
  // a now-deleted user, which would otherwise quietly render as a missing
  // badge later. Parallel reads keep this O(1) round-trip.
  const docs = await Promise.all(candidates.map((id) => ctx.db.get(id)));
  const valid: Id<"users">[] = [];
  for (let i = 0; i < docs.length; i++) {
    if (!docs[i]) throw new Error("Co-maker not found");
    valid.push(candidates[i]);
  }
  return valid;
}

async function validateImage(ctx: QueryCtx, storageId: Id<"_storage">) {
  const meta = await ctx.db.system.get(storageId);
  if (!meta) throw new Error("Uploaded image not found");
  if (meta.size > MAX_IMAGE_BYTES) {
    const mb = Math.round(MAX_IMAGE_BYTES / 1024 / 1024);
    throw new Error(`Image is too large (max ${mb} MB)`);
  }
  if (!meta.contentType || !ALLOWED_IMAGE_TYPES.includes(meta.contentType)) {
    throw new Error("Unsupported image type (use PNG, JPEG, WebP, or GIF)");
  }
}

// React auto-escapes text at render, so this is defense in depth: drop
// control chars that can break sorting, search, and copy/paste, and which
// have no legitimate place in user-facing copy.
function sanitizeText(s: string): string {
  return s.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, "");
}

function boundedText(
  raw: string,
  label: string,
  min: number,
  max: number,
): string {
  const trimmed = sanitizeText(raw).trim();
  if (trimmed.length < min) {
    throw new Error(`${label} must be at least ${min} characters`);
  }
  if (trimmed.length > max) {
    throw new Error(`${label} must be ${max} chars or fewer`);
  }
  return trimmed;
}

function normalizeHttpUrl(s: string): string {
  let parsed: URL;
  try {
    parsed = new URL(s.trim());
  } catch {
    throw new Error("URL is not valid");
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new Error("URL must use http or https");
  }
  return parsed.toString();
}

function slugify(name: string): string {
  return name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

async function uniqueSlug(ctx: QueryCtx, name: string): Promise<string> {
  const base = slugify(name) || "product";
  let candidate = base;
  let n = 2;
  // Convex mutations are serializable, so this read-then-insert is conflict-safe.
  while (await slugExists(ctx, candidate)) {
    candidate = `${base}-${n++}`;
    if (n > 50) {
      candidate = `${base}-${Date.now().toString(36)}`;
      break;
    }
  }
  return candidate;
}

async function slugExists(ctx: QueryCtx, slug: string): Promise<boolean> {
  const hit = await ctx.db
    .query("products")
    .withIndex("by_slug", (q) => q.eq("slug", slug))
    .unique();
  return hit !== null;
}

function utcDayStart(ms: number): number {
  const d = new Date(ms);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
}

function resolveLaunchDay(
  status: "draft" | "scheduled" | "launched",
  scheduledFor: number | undefined,
): number {
  if (status === "draft") return DRAFT_LAUNCH_DAY;
  if (status === "launched") return utcDayStart(Date.now());
  // scheduled
  if (scheduledFor === undefined) {
    throw new Error("Scheduled launches require a scheduledFor date");
  }
  const day = utcDayStart(scheduledFor);
  const today = utcDayStart(Date.now());
  if (day <= today) {
    throw new Error("Scheduled date must be a future day (UTC)");
  }
  const maxDay = today + MAX_SCHEDULE_DAYS_AHEAD * 86_400_000;
  if (day > maxDay) {
    throw new Error(
      `Scheduled date can be at most ${MAX_SCHEDULE_DAYS_AHEAD} days ahead`,
    );
  }
  return day;
}
