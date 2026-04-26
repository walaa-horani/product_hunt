# Product Hunt Clone — Implementation Plan

A Next.js 16 + Convex + Clerk implementation of a Product Hunt-style daily-leaderboard product launch site. Real-time upvotes, threaded comments, file uploads, public profiles.

This document is the working blueprint: scope, architecture decisions, current build status, and the roadmap to a shippable MVP.

---

## 1. Scope

**In scope (the original spec):**

- Clerk auth (Google, GitHub, email) with Convex user sync via webhook.
- Product submissions: name, tagline, URL, category, thumbnail, gallery, maker + co-makers.
- Daily leaderboard grouped by date, ranked by upvotes, real-time.
- Upvoting with one-vote-per-user enforcement and animated counter UI.
- Product detail pages at `/posts/[slug]` with description, gallery, maker blurb.
- Nested comment threads.
- Public user profiles showing launches and upvoted products.
- Tailwind v4 + Shadcn UI, full TypeScript, Convex queries/mutations only.

**Explicitly out of scope (for now):**

- ~~Search / category filtering.~~ Built — see §7.
- Notifications (email or in-app).
- Editing or deleting products / comments after creation.
- Moderation tooling.
- Analytics, A/B tests, feature flags.
- Pagination beyond the daily groups.
- Rate limiting, optimistic updates, image CDN tuning — flagged as polish in §7.

---

## 2. Tech Stack

| Layer | Choice | Why |
|---|---|---|
| Framework | Next.js 16 (App Router) | Modern, server components for SEO, edge-ready |
| Backend | Convex | Real-time subscriptions, transactional mutations, file storage — no infra to manage |
| Auth | Clerk | Drop-in social login, JWT integrates cleanly with Convex |
| Styling | Tailwind v4 + Shadcn UI (new-york theme) | Fast iteration, design tokens via CSS vars |
| Animation | Framer Motion | Layout reorder + counter roll for upvote interactions |
| Icons | Lucide | Consistent with Shadcn defaults |
| Language | TypeScript (strict) | Required by spec |

Package manager: `pnpm`. OS: developed on Windows; runtime is platform-agnostic.

---

## 3. Architecture at a Glance

```
┌──────────────────────────────┐         ┌──────────────────────────────┐
│        Next.js 16            │         │           Clerk              │
│    (App Router + RSC)        │◄───────►│  (Auth, JWT, social login)   │
│                              │  JWT    │                              │
│  Server pages (SEO):         │         └──────────────┬───────────────┘
│   - preloadQuery() for       │                        │
│     /posts/[slug] etc.       │                        │  webhook
│  Client components:          │                        │  (Svix-signed)
│   - useQuery (subscriptions) │                        ▼
│   - useMutation              │         ┌──────────────────────────────┐
└──────────────┬───────────────┘         │      Convex (managed)        │
               │                         │                              │
               │   queries/mutations     │  Tables: users, products,    │
               └────────────────────────►│         votes, comments      │
                                         │  File storage                │
                                         │  HTTP routes (webhooks)      │
                                         │  Real-time subscriptions     │
                                         └──────────────────────────────┘
```

### Real-time model
Every `useQuery` is a live subscription. When a mutation writes a row that another query reads, Convex re-runs that query on the server and pushes the new result to every subscribed client. **No pub/sub wiring on our side.**

### File upload model
Upload bytes go **browser → Convex storage directly** via a signed URL — never through our function runtime or the Next.js server. The mutation that creates a product passes only the short `Id<"_storage">` string. See §6.2 for the validation gate.

### Auth model
- Clerk issues a JWT signed under a deployment-specific issuer domain.
- `auth.config.ts` registers Clerk as a JWT provider for Convex.
- `ConvexProviderWithClerk` plumbs the JWT to every `useQuery`/`useMutation`.
- A webhook (`/clerk-users-webhook`) syncs Clerk's user state into our `users` table.
- A lazy-create fallback in `requireCurrentUser` handles the brief race between signup and webhook delivery, and existing Clerk users that predate the webhook.

---

## 4. Convex Schema

Source: [convex/schema.ts](convex/schema.ts)

```ts
users         → clerkId, email, name, username, imageUrl, bio
products      → name, slug, tagline, description, url, category,
                thumbnailId, galleryIds[], makerId, coMakerIds[],
                launchDayStart, upvoteCount, commentCount, status
votes         → userId, productId
comments      → productId, userId, parentId?, content
notifications → userId (recipient), actorId, type, productId,
                commentId?, readAt?
```

### Why each shape

- **`users.clerkId` is the join key** between Clerk identity and our domain. Indexed via `by_clerk_id` for O(1) resolution from `ctx.auth.getUserIdentity().subject`.
- **`products.upvoteCount` and `commentCount` are denormalized.** Maintained transactionally inside the vote/comment mutations so the leaderboard can rank via index instead of counting rows on every read.
- **`launchDayStart` is UTC ms at start-of-day.** Server-controlled, never trusted from the client. Numeric so the index supports range queries later (e.g., "this week").
- **`by_day_and_upvotes` compound index** on `["launchDayStart", "upvoteCount"]` gives the daily leaderboard `eq(today).order("desc")` with no in-memory sort.
- **`votes.by_user_and_product` compound index** enforces the one-vote-per-user invariant via a uniqueness check before insert. Convex transactions make the read-then-insert conflict-safe.
- **`comments.parentId` adjacency list** with `by_product_and_parent` index. Threading is enforced flat at 2 levels server-side (see §5.6).
- **`users.search_username` search index** powers the co-maker typeahead. Search by username (the @-handle) rather than display name keeps the result list predictable and lines up with how PH-style products usually mention people.
- **`products.by_maker_and_status` compound index** lets the public profile filter to launched-only without scanning past a maker's drafts/scheduled. Without this, the profile would have to take(N) and post-filter, risking missing real launches buried under many drafts.
- **`products.search_name` search index** (with `category` as a filter field) powers full-text search. Pairs with **`by_category_and_upvotes`** compound index for category-only browsing ranked by upvotes — neither path needs an in-memory sort.
- **`notifications.by_user_and_read` compound index** lets the bell badge seek straight to `(viewer, readAt=undefined)` without scanning read items. **`by_user`** powers the recent list view. **`by_product`** is just for the cascade-delete path on `products.remove`.

---

## 5. Feature Plan

Each feature lists: what it does, the queries/mutations involved, the files, and current status.

### 5.1 Authentication

**Status:** ✅ Built, including the lazy-create safety net.

- Clerk handles all social/email login. We don't render forms — `<SignInButton mode="modal">` does the work.
- [proxy.ts](proxy.ts) (Next 16's renamed middleware) protects `/launch(.*)`. Other auth gating is per-mutation via `requireCurrentUser`.
- [convex/auth.config.ts](convex/auth.config.ts) registers Clerk as a JWT provider. Requires `CLERK_JWT_ISSUER_DOMAIN` set on the Convex deployment.
- [convex/http.ts](convex/http.ts) exposes `POST /clerk-users-webhook`, Svix-verified. Handles `user.created`, `user.updated`, `user.deleted`.
- [convex/users.ts](convex/users.ts) holds the `current` query, `upsertFromClerk` / `deleteFromClerk` internal mutations called by the webhook, and `requireCurrentUser` / `getCurrentUser` helpers used by every authenticated function.
- **Webhook setup**: Clerk dashboard → Webhooks → endpoint URL `https://<deployment>.convex.site/clerk-users-webhook`, secret stored on Convex as `CLERK_WEBHOOK_SECRET`.

### 5.2 Product Submissions

**Status:** ✅ Built, with full lifecycle (draft / scheduled / launched), co-maker tagging, and maker-only edit + delete UIs.

#### Lifecycle

The `products.status` field is the single source of truth: `"draft" | "scheduled" | "launched"`.

| Status | `launchDayStart` value | Visibility |
|---|---|---|
| `draft` | `0` (sentinel — never matches any real day's index lookup) | Maker-only via `getBySlug` + `listMine` |
| `scheduled` | UTC day-start of the chosen future day | Maker-only until the day arrives; then automatically picked up by the daily leaderboard via the `by_day_and_upvotes` index — no cron needed |
| `launched` | UTC day-start of today | Public everywhere |

State transitions:
- `draft → launched` via `publish()` — also fires the queued co-maker notifications that were skipped at draft creation.
- `scheduled → launched` via `publish()` (early manual publish) or naturally when its `launchDayStart` matches today's index seek.
- No reverse transitions. Once launched, always launched.

#### Functions

- `convex/products.ts:generateUploadUrl` — auth-gated mutation that returns a signed Convex storage URL.
- `convex/products.ts:create` — auth-gated, **rate-limited** (3/hour per user, applied to drafts too so bots can't bypass with `status: "draft"`). Accepts optional `status` (default `"launched"`) + `scheduledFor` (UTC ms; required when `status === "scheduled"`). Server-side `resolveLaunchDay` enforces the date is in the future and within `MAX_SCHEDULE_DAYS_AHEAD` (60). Validates inputs as before. Co-maker notifications fire only when `status === "launched"`; deferred for drafts/scheduled until publish.
- `convex/products.ts:publish` — auth-gated, **maker-only**. Idempotent on already-launched products (no-op). Patches `status: "launched"` and resets `launchDayStart` to today, then fires the deferred co-maker notifications.
- `convex/products.ts:update` — auth-gated, **maker-only**. Patches text fields + co-makers always. Image fields (`thumbnailId`, `galleryIds`) are only accepted when `product.status !== "launched"` — server throws otherwise so existing upvoters never see images change underneath them. Stale storage objects are deleted in the same transaction so dropping a gallery image doesn't leak storage. `scheduledFor` accepted only when `product.status === "scheduled"`. Slug is intentionally immutable.
- `convex/products.ts:remove` — auth-gated, **maker-only**. Cascades: deletes all votes, all comments, the thumbnail, every gallery image, all notifications referencing this product (via `notifications.by_product` index), then the product row — one transaction.
- `convex/products.ts:listMine` — auth query returning `{ drafts, scheduled, launched }` for the signed-in viewer. Powers the `/launches` management page. Capped at the 100 most recent products per maker.
- `convex/products.ts:getBySlug` — public, but enforces a privacy gate: if `status !== "launched"` and `viewer._id !== makerId`, returns `null` — making the page render `notFound()` exactly like a missing slug, with no information leak about whether a draft with that name exists.

#### UI

- [components/launch-form.tsx](components/launch-form.tsx) — adds a "When to launch" radio group: **Launch now / Schedule for / Save as draft**, with a `<input type="datetime-local">` for the scheduled option. Drafts and scheduled redirect to `/launches`; immediate launches go to the public detail page.
- [components/edit-product-form.tsx](components/edit-product-form.tsx) — for unpublished products, exposes thumbnail + gallery editors (kept-vs-new state, with stale storage cleaned up server-side) and a **Publish now** button. For scheduled products, also shows a reschedule date picker. For launched products, behavior is unchanged: text-only edits, no image fields.
- [app/launches/page.tsx](app/launches/page.tsx) + [components/launches-page.tsx](components/launches-page.tsx) — owner-only management page. Three sections: Drafts, Scheduled (with the day shown), Launched (with vote/comment counts). Each row exposes **Publish** (pre-launch) and **Edit**. Auth-gated via [proxy.ts](proxy.ts).
- [components/site-header.tsx](components/site-header.tsx) — new "Launches" link inside `<SignedIn>` (hidden on mobile to keep the header tight).
- [components/launch-form.tsx](components/launch-form.tsx) — the form. Uses Shadcn `Input`/`Textarea`, native `<select>` for category, file inputs with previews and remove buttons.
- [lib/image-resize.ts](lib/image-resize.ts) — client-side resize to WebP at 1600px / quality 0.85 before upload. GIFs pass through to preserve animation.
- Validation is layered: client pre-check (UX) → client resize (size reduction) → server `validateImage` (authoritative — see §6.2).
- **Limits:** thumbnail required, gallery up to 6, max 5 MB per stored image, mime allowlist `png|jpeg|webp|gif` (no SVG due to XSS risk).
- [components/launch-form.tsx](components/launch-form.tsx) — the form. Uses Shadcn `Input`/`Textarea`, native `<select>` for category, file inputs with previews and remove buttons.
- [lib/image-resize.ts](lib/image-resize.ts) — client-side resize to WebP at 1600px / quality 0.85 before upload. GIFs pass through to preserve animation.
- Validation is layered: client pre-check (UX) → client resize (size reduction) → server `validateImage` (authoritative — see §6.2).
- **Limits:** thumbnail required, gallery up to 6, max 5 MB per stored image, mime allowlist `png|jpeg|webp|gif` (no SVG due to XSS risk).

**Spec compliance:**
- [x] Co-maker picker — built. New `convex/users.ts:search({ query })` query backed by a `searchIndex("search_username", { searchField: "username" })` on the `users` table. Returns up to 8 matches and excludes the viewer. [components/co-maker-picker.tsx](components/co-maker-picker.tsx) is a debounced typeahead (200ms) with selected makers shown as removable chips. Wired into both [launch-form.tsx](components/launch-form.tsx) and [edit-product-form.tsx](components/edit-product-form.tsx). Capped at 4 co-makers per product, enforced server-side in `products.ts:sanitizeCoMakerIds`. The detail page already renders co-makers in the Makers section.
- [x] Edit + delete UIs — built. Detail page shows an **Edit** button next to **Visit** when `viewer._id === product.maker._id`. The button opens [/posts/[slug]/edit](app/posts/%5Bslug%5D/edit/page.tsx), a server-side ownership-gated route that renders [components/edit-product-form.tsx](components/edit-product-form.tsx). Form lets the maker update text fields and co-makers (thumbnail and gallery are deliberately immutable post-launch) and includes a destructive **Delete product** button with confirmation. Deletes cascade votes, comments, and storage objects via the existing `products.remove` mutation.

### 5.3 Daily Leaderboard

**Status:** ✅ Built.

- `convex/products.ts:getDailyLeaderboard({ dayStart })` — uses the `by_day_and_upvotes` compound index with `eq(dayStart).order("desc")`. Joins thumbnail URL, maker blurb, and per-viewer `hasVoted` flag.
- [components/feed.tsx](components/feed.tsx) — renders Today, Yesterday, and the prior 5 days. Each `DaySection` is its own `useQuery` so an upvote on Today doesn't invalidate Yesterday's subscription.
- [app/page.tsx](app/page.tsx) — server component that renders the hero strip + the client `<Feed />`.
- **Empty states:** Today shows a CTA card with a sign-in-aware "Submit your product" button. Past days with no products are hidden, not rendered as "0 launches".
- **Reorder animation:** `<motion.li layout>` slides rows into their new rank when an upvote bumps them.
- **Day boundary:** UTC-based, computed by the client and passed as `dayStart` ms. Stored as UTC, rendered in viewer's local tz.

### 5.4 Real-time Upvoting

**Status:** ✅ Built. No optimistic updates; not needed at current latency.

- `convex/votes.ts:toggleUpvote({ productId })` — auth-gated. In one transaction:
  1. Read product.
  2. Read existing vote via `by_user_and_product` index.
  3. If exists → delete vote + decrement counter. Else → insert vote + increment counter.
  Returns `{ voted, count }`.
- [components/upvote-pill.tsx](components/upvote-pill.tsx) — shared between the feed and the detail page. Two sizes (`sm`, `lg`).
- **Animated counter:** `<AnimatePresence mode="popLayout">` with `key={count}` produces a digit-roll on every change.
- **Sign-in flow:** unauthenticated clicks open the Clerk sign-in modal (`<SignInButton mode="modal">` wrapper).
- Spec mentions "downvote" — intentionally not implemented. Product Hunt uses upvote-only; explicit downvotes are noisy.

### 5.5 Product Detail Pages

**Status:** ✅ Built.

- Route: [app/posts/[slug]/page.tsx](app/posts/%5Bslug%5D/page.tsx) — server component using `preloadQuery(api.products.getBySlug)` so the page is SEO-friendly. Calls `notFound()` if the slug doesn't exist.
- `convex/products.ts:getBySlug({ slug })` — joins thumbnail URL, all gallery URLs, maker, co-makers, and per-viewer `hasVoted`.
- [components/product-detail.tsx](components/product-detail.tsx) — client component that hydrates from the preloaded query and subscribes for live updates (upvotes, comments).
- **Slug stability:** generated server-side at create time, conflict-safe via `by_slug` index. Once assigned, never changes.

**Known minor issue:** `preloadQuery` runs anonymous on the server, so `hasVoted` is `false` on first paint and flips to correct on client hydration (~100ms flicker). Fix is to plumb `auth().getToken({ template: "convex" })` into the preload call. Tracked in §7.

### 5.6 Nested Comments

**Status:** ✅ Built, including author-only delete UI.

- `convex/comments.ts:listByProduct({ productId })` — `by_product` index, returns flat list with batch-loaded author info (one read per unique author, not per comment). Includes the author's `userId` so the client can decide whether to show a delete button.
- `convex/comments.ts:create({ productId, content, parentId? })` — auth-gated, **rate-limited** (20/min per user). Validates content length, sanitizes control chars, bumps `products.commentCount` in the same transaction. **Re-parents to grandparent** if `parentId` already has a parent — keeps threads at most 2 levels deep.
- `convex/comments.ts:remove({ commentId })` — auth-gated, **author-only** (server-side `userId === user._id` check). Cascades: deletes all replies and the comment itself, then patches `commentCount` to subtract `1 + replies.length`.
- [components/comment-thread.tsx](components/comment-thread.tsx) — client component. Builds the reply tree client-side from the flat list (`Map<parentId, Comment[]>`), renders top-level + indented replies. Each comment exposes a **Reply** button always and a **Delete** button only when `viewerId === comment.userId` — uses `window.confirm()` for the destructive step.
- Reply forms appear inline on demand. Sign-in required to comment.

**Why 2 levels and not arbitrary depth:** Reddit-style infinite nesting requires non-trivial UI (collapsing chains, avoiding horizontal overflow on mobile). Product Hunt itself caps at 2. Extending later is a server-side change only.

### 5.7 User Profiles

**Status:** ✅ Built, including bio editing.

- `convex/users.ts:getByUsername(username)` — resolves user via `by_username` index (using `.first()`, not `.unique()`, to defend against the rare lazy-create username collision), then in parallel loads up to 50 most-recent launches via `products.by_maker` and 50 most-recent upvoted products via `votes.by_user`. Returns profile blurb + `launches[]` + `upvoted[]`, each item with thumbnail URL resolved.
- `convex/users.ts:updateMyProfile({ bio })` — auth-gated mutation. Sanitizes control chars, length-bounded at 500 chars. Empty string clears the field. Patches the viewer's row only — no `userId` argument, so users cannot edit anyone else's profile via the API.
- Route: [app/u/[username]/page.tsx](app/u/%5Busername%5D/page.tsx) — server component using `preloadQuery`, calls `notFound()` on miss.
- [components/profile-page.tsx](components/profile-page.tsx) — Product-Hunt-style layout: large avatar with letter fallback, name + @username, metadata row (`N launches · N upvoted · Joined Month YYYY`), and three tabs: **About**, **Launches**, **Upvoted**.
  - **About tab**: bio display, with empty-state "Add a bio" CTA when the viewer is the owner.
  - **Edit profile** button + the empty-state "Add a bio" link both navigate to [/settings/profile](app/settings/profile/page.tsx) — the dedicated edit page (see below).
  - The Edit button only renders when `viewer._id === data._id`, but UI hiding is purely cosmetic. The security gate is in the mutation: `updateMyProfile` takes no `userId`, so it can only ever patch whoever is signed in.
- [app/settings/profile/page.tsx](app/settings/profile/page.tsx) + [components/edit-profile-form.tsx](components/edit-profile-form.tsx) — dedicated edit page, protected at the middleware level (signed-out → Clerk redirect). Shows read-only Name / Username / Email (sourced from Clerk) plus the editable bio with character counter. Save → navigates back to `/u/<username>`. Cancel → same.
- Clerk-owned fields (name, avatar, username) are not editable from this page. Clerk's own `UserButton` modal owns those — the read-only fields make this explicit so users aren't confused about why they can't change them here.
- Maker badges in [components/product-detail.tsx](components/product-detail.tsx) and comment authors in [components/comment-thread.tsx](components/comment-thread.tsx) now link to `/u/<username>`. Usernames are URL-encoded since lazy-created fallbacks can contain dots/hyphens.
- **Pagination:** capped at 50 items per list. The `take(50)` calls in the query are the intervention point if a power user ever exceeds that.

### 5.8 Notifications

**Status:** ✅ Built. In-app only — no email/push delivery.

- Three notification types fan out automatically inside the source mutation, so the notification commit is part of the same Convex transaction as the triggering write:
  - `comment` — top-level comment on a product → notify the maker.
  - `reply` — reply to a comment → notify the parent comment's author. (Re-parented replies notify the *top-level* author, which is correct: it's their thread.)
  - `co_maker` — product launched with you tagged → notify each tagged co-maker.
- `convex/notifications.ts:notify(ctx, ...)` is the single fan-out helper. It silently no-ops when `actorId === userId`, so the maker never gets a "you commented on your own product" or "you tagged yourself" notification even if the upstream code passes self-referencing args.
- `convex/notifications.ts:list` returns the most recent 50 with batch-loaded actor + product (deduped — many notifications often share an actor). Tolerates orphan rows whose product or actor was deleted by filtering them out at the read layer.
- `convex/notifications.ts:unreadCount` uses the `by_user_and_read` compound index to seek straight to the unread bucket. No scan of read items.
- `convex/notifications.ts:markRead` and `markAllRead` — auth-gated, recipient-only (server-side `note.userId === user._id` check). Mutations are idempotent (no-op when already read).
- [components/notifications-bell.tsx](components/notifications-bell.tsx) — bell icon mounted in [site-header.tsx](components/site-header.tsx) inside `<SignedIn>`. The badge subscribes to `unreadCount` always so it updates in real time; the recent list query is lazy (only subscribes once the user opens the popover) to save subscription cost on users who never click. Click-outside-to-close + auto-mark-read on item click.
- **Cascade-delete:** `products.remove` calls `deleteNotificationsForProduct` (uses the `by_product` index) before the row is dropped. Comment deletes deliberately do NOT cascade — orphan reply notifications just point at the product page, which is harmless, and skipping the cleanup avoids paying for a `by_comment` index on every notification insert.
- **Safety net:** `notifications.sweepOrphans` is an internal mutation that walks the table and removes rows whose product or actor no longer exists. Mirrors the `integrity.ts` repair pattern; not yet wired into the daily cron — wire it in once production traffic justifies the daily scan cost.

---

## 6. Cross-cutting Concerns

### 6.1 Validation strategy

Three-layer pattern, applied to every user input:

1. **Browser-side preflight** — fast UX feedback, can be bypassed.
2. **Browser-side normalization** — image resize, string trimming.
3. **Server-side authoritative gate** — runs inside the mutation, transactional, rejects bad data before any row commits.

The server is the only layer that counts. Layers 1–2 exist purely to make the happy path feel good.

### 6.2 Image upload + cost model

- **Upload path:** browser PUTs directly to Convex storage via `generateUploadUrl()`. Bytes never touch our function runtime or the Next.js server.
- **Validation gate:** `convex/products.ts:validateImage` reads `ctx.db.system.get(storageId)` for `{ size, contentType }` before committing the product row.
- **Limits:** ≤ 5 MB per image, mime in `[png, jpeg, webp, gif]`. SVG excluded (XSS).
- **Resize:** client converts to WebP @ 1600px / 0.85 — typical phone photo lands ~300 KB. This is the real cost-control mechanism.
- **Egress:** product images served directly from Convex storage. Currently `<Image unoptimized />` — will switch to `next/image` with Convex storage in `images.remotePatterns` (see §7).

### 6.3 Real-time consistency

- All counter updates (`upvoteCount`, `commentCount`) happen inside the same transaction that writes the underlying row. A reader can never see a counter that disagrees with the rows it derives from.
- Slug generation: read-then-insert is conflict-safe because Convex mutations are serializable. Concurrent submitters with the same name see `name`, `name-2`, `name-3` deterministically.
- Vote uniqueness: enforced by the `by_user_and_product` index lookup before insert, inside the same transaction.

### 6.4 Security posture

The security model rests on five pillars. Each maps to a piece of code, not a doc.

**Authentication.** Every mutation that writes user-attributable data calls `requireCurrentUser(ctx)` from [convex/users.ts](convex/users.ts). It either returns a `Doc<"users">` or throws "Not signed in". Queries that need viewer context use `getCurrentUser(ctx)` (returns null instead of throwing — read paths shouldn't 401).

**Authorization (server-side ownership).** The frontend never gates writes on its own — every edit/delete is gated by a server-side ownership check:

```ts
if (product.makerId !== user._id) {
  throw new Error("Forbidden: only the maker can edit this product");
}
```

Applied in:
- `products.update` and `products.remove` — only the original maker.
- `comments.remove` — only the comment author.

Hiding buttons in the UI is purely cosmetic. The mutations are the security boundary.

**Rate limiting.** Per-user limits enforced via `@convex-dev/rate-limiter` ([convex/rateLimits.ts](convex/rateLimits.ts)):

| Mutation | Limit | Burst | Why |
|---|---|---|---|
| `votes.toggleUpvote` | 30/min | 5 | Allows fast browsing, blocks toggle-spam |
| `products.create` | 3/hour | — | Real PH allows 1/day per maker; 3/hour is generous |
| `comments.create` | 20/min | 5 | Engaged discussion-friendly cap |

All keyed by `users._id` so well-behaved users aren't punished for someone else's spam. Exceeding the limit throws a `ConvexError` the client can surface.

**Input validation + XSS.** Three guards stack:

1. **Convex argument validators** (`v.string()`, `v.id()`, `v.array(...)`) reject the wrong *type* before the handler runs — no need to check.
2. **`boundedText(raw, label, min, max)`** trims, strips control chars (`sanitizeText`), and enforces bounds for every user-supplied string.
3. **`normalizeHttpUrl(s)`** uses the WHATWG `URL` parser and rejects anything that isn't `http:` or `https:` — no `javascript:`, `data:`, `file:`, `vbscript:`.

XSS is prevented at *render* time by React's default text escaping. The codebase **never** uses `dangerouslySetInnerHTML` with user content. Descriptions and comments render via `{value}` interpolation in JSX, so even a literal `<script>` ends up as the four-character string `&lt;script&gt;` in the DOM. If we add a Markdown renderer later, `sanitize-html` (or `rehype-sanitize`) becomes mandatory at that point.

We deliberately don't use Zod here. Convex's built-in validators cover argument shapes; the handler-level helpers cover content rules. Adding Zod would be a third source of truth for the same constraints.

**Idempotency + double-vote prevention.** `votes.toggleUpvote` reads the existing vote via the `by_user_and_product` index, then either deletes it or inserts a new one — all in one transaction. Convex's serializable OCC means two simultaneous toggles can't both insert: the second sees the first's write at commit time, conflicts, and retries. After retry it sees the existing vote and either returns to a clean state or no-ops. Result: replaying the same `toggleUpvote(productId)` request N times is equivalent to playing it `N mod 2` times. Bots can't run up the score.

**Data integrity.** `upvoteCount` and `commentCount` are denormalized for ranking performance. They cannot drift in normal operation because:

- `votes.toggleUpvote` writes the vote row and patches the counter inside the same transaction.
- `comments.create` and `comments.remove` write the comment(s) and patch the counter inside the same transaction.

If drift ever occurs (manual writes via the Convex dashboard, schema migration mishaps, future bugs), [convex/integrity.ts](convex/integrity.ts) provides internal-only auditors that recount and report drift, plus matching `repair*` mutations that recompute from the source of truth:

```bash
pnpm exec convex run integrity:auditUpvoteCounts
pnpm exec convex run integrity:repairUpvoteCounts
pnpm exec convex run integrity:auditCommentCounts
pnpm exec convex run integrity:repairCommentCounts
```

These are internal — not callable from clients. Wire them into a daily cron job once in production.

---

## 7. Roadmap

### Now
All headline spec features are built. The remaining work is polish + nice-to-haves.

### Polish round (before any "ship to users" moment)
- [x] **`next/image` + `images.remotePatterns`** for the Convex storage domain — configured in [next.config.ts](next.config.ts) with `*.convex.cloud`. Thumbnails on home/profile/detail pages and gallery images all serve through Next's optimizer with WebP/AVIF + long cache TTLs.
- [x] **Server-side Clerk token forwarded to `preloadQuery`** on `/posts/[slug]` and `/u/[username]` — extracted to [lib/convex-auth.ts:`getConvexAuthToken`](lib/convex-auth.ts) and consumed by both server pages. `hasVoted` and other per-viewer fields now render correctly on first paint instead of flipping after hydration.
- [x] **Cron-scheduled integrity checks** — [convex/crons.ts](convex/crons.ts) runs `integrity.dailyIntegrityCheck` at 04:00 UTC daily. Combined audit + repair pass: any drift gets logged via `console.warn` (visible in Convex function logs) before being repaired, so a real bug surfaces in logs even though the data self-heals.
- [x] **Orphan-storage cleanup** — `integrity.sweepOrphanStorage` runs hourly via the same cron file. Deletes any `_storage` object older than 6 hours that no product references (handles closed-tab uploads, server-side `create` rejections after a successful PUT, etc).
- [x] **Removed `@clerk/clerk-react`** from `package.json` — the starter dropped it in but nothing imported it.
- [x] **Description rendering policy locked in: plain text.** Stored as trimmed plain text, rendered via `{description}` JSX interpolation with `whitespace-pre-wrap` for line breaks. React's default escaping is the entire XSS story for this content. If we ever switch to Markdown, the upgrade path requires adding `rehype-sanitize` (or equivalent) at render time and is **not** safe to do without sanitization. The same policy applies to `comment.content` and `users.bio`.
- [ ] Optimistic update on `toggleUpvote` (Convex `.withOptimisticUpdate`) — explicitly deferred. Convex round-trip is well under 100ms locally; the layout-reorder animation already masks any perceived lag. Revisit only if real users surface complaints.

### Nice-to-have, not in spec
- [x] Co-maker tagging UI — built. See §5.2.
- [x] Search / category filtering — built. New `products.searchAndFilter({ query?, category? })` query backed by a `searchIndex("search_name", { searchField: "name", filterFields: ["category"] })` plus a `by_category_and_upvotes` compound index for category-only browsing. [components/feed-filters.tsx](components/feed-filters.tsx) is the search bar + category select; URL state lives in `?q=` / `?category=` so searches are shareable and back-button works. [components/feed.tsx](components/feed.tsx) reads the params and swaps the daily-grouped sections for a flat ranked list when either filter is active. Capped at 50 results (the `+` suffix on the count signals when the cap was hit). [components/product-row.tsx](components/product-row.tsx) was extracted so the row markup is shared between daily and search modes. The home page wraps `<Feed />` in `<Suspense>` because `useSearchParams` requires it.
- [x] Edit / delete own products + comments — built. See §5.2 and §5.6 for details.
- [x] Toast rate-limit errors — built. [lib/toast-error.ts](lib/toast-error.ts) wraps Sonner with `isRateLimitError` detection from `@convex-dev/rate-limiter`; rate-limit rejections render a friendly "Slow down — too much {action}" toast with the formatted retry-after, while other errors fall back to a plain error toast. Wired into [upvote-pill.tsx](components/upvote-pill.tsx) (toggleUpvote) and [comment-thread.tsx](components/comment-thread.tsx) (create + remove). Sonner `<Toaster />` mounted in [app/layout.tsx](app/layout.tsx).
- [x] Notifications (comments on your products, replies to your comments, co-maker tags) — built. See §5.8. Mentions inside comment bodies (e.g. `@username`) are not implemented; would need a parser + notify hook in the same place as the existing fan-out.
- [x] Paid Pro tier (Clerk Billing) — built. See §11.
- [ ] Email digests for daily winners.

---

## 8. File Map

```
app/
  layout.tsx              Root layout, ClerkProvider + ConvexClientProvider
  page.tsx                Home: SiteHeader + hero + Feed
  globals.css             Tailwind v4 + Shadcn design tokens
  launch/
    page.tsx              /launch — wraps LaunchForm
  launches/
    page.tsx              /launches — owner's drafts + scheduled + launched
  posts/
    [slug]/
      page.tsx            /posts/[slug] — server preload + notFound
      edit/
        page.tsx          /posts/[slug]/edit — maker-only edit/delete
  u/
    [username]/
      page.tsx            /u/[username] — public profile
  settings/
    profile/
      page.tsx            /settings/profile — bio editor (auth-gated)
  pricing/
    page.tsx              /pricing — Clerk PricingTable
  analytics/
    page.tsx              /analytics — Pro-gated dashboard

components/
  ConvexClientProvider.tsx
  site-header.tsx
  feed.tsx                Daily sections + search-results mode (URL-driven)
  feed-filters.tsx        Search bar + category select, URL-synced
  product-row.tsx         Row markup shared between daily + search lists
  notifications-bell.tsx  Header bell + unread badge + popover list
  launches-page.tsx       Owner's drafts/scheduled/launched manager
  upvote-pill.tsx         Shared between feed + detail
  launch-form.tsx         Submit form with image pickers
  product-detail.tsx
  comment-thread.tsx
  co-maker-picker.tsx     Debounced typeahead used in launch + edit forms
  profile-page.tsx
  edit-profile-form.tsx
  edit-product-form.tsx
  pro-badge.tsx           Inline Pro pill for Super User identities
  pricing-page-client.tsx Wraps Clerk's PricingTable
  sponsored-label.tsx     "Sponsored" disclosure on boosted leaderboard rows
  view-tracker.tsx        Fires recordView once on detail page mount
  analytics-dashboard.tsx The /analytics body
  ui/
    button.tsx
    card.tsx
    input.tsx
    textarea.tsx
    skeleton.tsx

convex/
  schema.ts               Tables + indexes
  convex.config.ts        Component wiring (rate limiter)
  auth.config.ts          Clerk JWT provider
  http.ts                 /clerk-users-webhook (Svix-verified)
  crons.ts                Hourly orphan sweep + daily integrity check
  rateLimits.ts           Per-user limits for upvote / create / comment
  users.ts                current, upsertFromClerk, deleteFromClerk,
                          getByUsername, updateMyProfile, search,
                          requireCurrentUser (lazy-creates), getCurrentUser
  products.ts             generateUploadUrl, create, publish, update,
                          remove, getDailyLeaderboard, searchAndFilter,
                          getBySlug, listMine, validateImage
  votes.ts                toggleUpvote (rate-limited)
  comments.ts             listByProduct, create, remove
  notifications.ts        list, unreadCount, markRead, markAllRead,
                          notify (helper), deleteNotificationsForProduct,
                          sweepOrphans (internal)
  subscriptions.ts        getMyStatus, upsertFromClerk, deleteFromClerk,
                          isUserPro, requirePro
  analytics.ts            myAnalytics (Pro-gated)
  integrity.ts            Audit/repair for counters + orphan storage sweep

lib/
  utils.ts                cn() helper
  image-resize.ts         Browser-side WebP resize
  convex-auth.ts          Server-side Clerk token forwarder for preloadQuery
  toast-error.ts          Rate-limit-aware Sonner error toast helper
  categories.ts           Single source of truth for product category list
  use-pro-status.ts       Client hook reading subscriptions.getMyStatus

proxy.ts                  Next 16 middleware — protects /launch, /launches,
                          /settings, /analytics, /posts/[slug]/edit
components.json           Shadcn config (so `shadcn add` works later)
```

---

## 9. Operations

### Required environment variables

**On Convex deployment** (set via `pnpm exec convex env set <NAME> <value>`):

| Var | Source | Purpose |
|---|---|---|
| `CLERK_JWT_ISSUER_DOMAIN` | Clerk → JWT Templates → "convex" template → Issuer URL | Convex validates incoming JWTs |
| `CLERK_WEBHOOK_SECRET` | Clerk → Webhooks → endpoint → Signing Secret | Svix signature verification on webhook |

**On Next.js** (`.env.local`):

| Var | Source | Purpose |
|---|---|---|
| `NEXT_PUBLIC_CONVEX_URL` | Convex dashboard | Where the React client connects |
| `CONVEX_DEPLOYMENT` | Created by `convex dev` | Local CLI uses this |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | Clerk dashboard | Frontend Clerk SDK |
| `CLERK_SECRET_KEY` | Clerk dashboard | Server-side Clerk SDK |

### Webhook checklist

1. In Clerk dashboard: **Webhooks → Add Endpoint**
2. URL: `https://<your-deployment>.convex.site/clerk-users-webhook` (note `.convex.site`, not `.convex.cloud`)
3. Events: `user.created`, `user.updated`, `user.deleted`
4. Copy the Signing Secret → `pnpm exec convex env set CLERK_WEBHOOK_SECRET <secret>`
5. Verify in Clerk's Message Attempts tab that deliveries return 200
6. Subscribe the same endpoint to subscription events: `subscription.created`, `subscription.updated`, `subscription.active`, `subscription.past_due`, `subscription.canceled` — drives the Convex `subscriptions` table for Pro gating (§11).

### Local development

```bash
pnpm install
pnpm run dev
```

`pnpm run dev` runs `convex dev --start "next dev"` — Convex watches and pushes function changes; Next runs the frontend.

### Deployment

- **Convex**: `pnpm exec convex deploy`. Set production env vars on the production deployment dashboard.
- **Next.js**: deploy to Vercel (or any Next-compatible host). Set the `NEXT_PUBLIC_CONVEX_URL` to the production Convex deployment URL.
- Add a production Clerk JWT issuer + webhook endpoint pointing at the production Convex `.convex.site` domain.

---

## 10. Decisions Log

Short-form rationale for choices that future-you will second-guess:

- **Denormalized counters over per-read aggregation** — the daily leaderboard sorts by upvote count; counting votes per product per render would be O(products × votes-per-product) per leaderboard view.
- **UTC day boundary stored, viewer-local rendered** — keeps the index numeric and simple; localization is a UI concern.
- **2-level comment threads** — UI complexity vs feature value tradeoff. Reddit-style nesting is a non-MVP UI project.
- **Lazy-create users in `requireCurrentUser`** — webhook is the canonical source but cannot be the *only* path; brief signup-to-webhook race + historical Clerk users would otherwise wedge users out of the app.
- **Client-side image resize over server-side** — server-side resize requires a Convex action that downloads + decodes bytes. Browser Canvas does it for free with no infra cost.
- **No Convex `Avatar` Shadcn component** — the only avatars rendered are Clerk-provided URLs and are unconditional `<img>` tags. Adding `@radix-ui/react-avatar` for a fallback letter is overkill.
- **No `react-hook-form` / `zod` on the launch form** — single-page form, no async validation, no shared schema. `useState` is enough until it isn't.
- **`unoptimized` on `next/image`** — unblocks dev without a `remotePatterns` config; will be removed in the polish round.
- **`launchDayStart = 0` sentinel for drafts** — keeps the field required and the leaderboard's compound index seek (`eq("launchDayStart", today)`) naturally excludes drafts without a separate filter. An optional field would have worked too but means handling `undefined` in every read path; a sentinel is one less branch.
- **Scheduled products use `_creationTime` for "saved", not `launchDayStart` for ordering.** The leaderboard sort is by upvote count, not creation time, so a product created as a draft yesterday and published today appears correctly on today's board after `publish()` resets `launchDayStart`.
- **No reverse lifecycle transitions** (launched → draft, etc). Once a product is on the public leaderboard, taking it back is a confusing UX (was it deleted? is it gone?). If a maker regrets a launch, `remove()` is the answer.
- **Image edits are only allowed pre-launch** even for the maker. Existing upvoters / commenters built mental context around the original images; swapping them post-launch silently is bad behavior. Delete + re-launch is the explicit path.
- **Publish is idempotent + irreversible.** Calling `publish()` on an already-launched product is a no-op (not an error) so a double-clicked button doesn't surface a scary message.
- **`MAX_SCHEDULE_DAYS_AHEAD = 60`** — long enough for any real product launch sequence, short enough that drafts don't sit scheduled for years and rot.

---

## 11. Billing & Pro plan

**Status:** ✅ Built.

The "Super User" tier is a $99/mo subscription managed by **Clerk Billing** (Clerk-managed Stripe gateway). Subscription state syncs into Convex via the existing Clerk webhook so server queries can gate without a JWT round-trip.

### What Pro buys
- **Sponsored leaderboard listings.** [`products.getDailyLeaderboard`](convex/products.ts) re-sorts each day's slice with Pro makers pinned to the top. Within each group (Pro vs free), upvote-desc order is preserved by the stable sort. The "Sponsored" pill on each row discloses the boost. [`searchAndFilter`](convex/products.ts) applies the same sort.
- **Pro badge across the platform.** Rendered next to display names in the product detail's maker section ([components/product-detail.tsx](components/product-detail.tsx)), in comment author lines ([components/comment-thread.tsx](components/comment-thread.tsx)), and on the public profile hero ([components/profile-page.tsx](components/profile-page.tsx)). Powered by [components/pro-badge.tsx](components/pro-badge.tsx) and decorated server-side via `isUserPro` queries.
- **Advanced analytics.** [`/analytics`](app/analytics/page.tsx) dashboard shows per-launch views, clicks, CTR%, upvotes, and comments, plus aggregate totals. Pro-gated server-side via [`subscriptions.requirePro`](convex/subscriptions.ts) and client-routed via `auth().has({ plan: "pro" })`.

### Schema additions
- **`subscriptions`** table: `clerkUserId`, `plan` (`"pro"`), `status` (`"active" | "past_due" | "canceled"`), `clerkSubscriptionId`, `currentPeriodEnd?`. One row per subscriber. Absence of a row means free; `"active"` status is required for Pro gating.
- **`products.viewCount` / `products.clickCount`**: optional denormalized counters bumped by `products.recordView` / `products.recordClick`. Optional so legacy products before the field existed don't fail validation; readers default missing values to 0.

### Functions
- [`subscriptions.getMyStatus`](convex/subscriptions.ts) (query): returns `{ plan: "pro" | "free" } | null`.
- [`subscriptions.upsertFromClerk`](convex/subscriptions.ts) / [`deleteFromClerk`](convex/subscriptions.ts) (internal mutations): webhook-driven sync. `upsertFromClerk` short-circuits on non-Pro plans (defense in depth).
- [`subscriptions.isUserPro(ctx, userId)`](convex/subscriptions.ts) / [`requirePro(ctx)`](convex/subscriptions.ts): server-side helpers.
- [`products.recordView`](convex/products.ts) / [`recordClick`](convex/products.ts) (public mutations, rate-limited per product): bump counters; silently no-op when over the limit. Anonymous — no auth required.
- [`analytics.myAnalytics`](convex/analytics.ts) (query, Pro-gated): per-launched-product stats.
- [lib/use-pro-status.ts](lib/use-pro-status.ts): client hook returning `{ isPro, isLoading }` — used by [components/site-header.tsx](components/site-header.tsx) to swap "Upgrade" ↔ "Analytics" CTAs.

### Webhook events
The existing `/clerk-users-webhook` endpoint also handles `subscription.created`, `subscription.updated`, `subscription.active`, `subscription.past_due`, and `subscription.canceled`. The first four upsert into `subscriptions`; the fifth flips status to canceled (we don't hard-delete to preserve audit history; the active-status filter in `getActiveSubByClerkId` makes deletion functionally redundant for gating).

### Setup additions
- Clerk dashboard: **Billing → Plans → Add Plan** with slug `pro`, $99/mo, scope = User.
- Clerk dashboard: **Webhooks → existing endpoint → subscribe** to the five `subscription.*` events. The signing secret is unchanged.
- Pricing page at [`/pricing`](app/pricing/page.tsx) renders Clerk's hosted `<PricingTable />`.

### Decisions
- **User-level subscriptions, not Org-level.** The original billing-direction memo planned org-level (a "team" maps to a Clerk Organization). The launched feature is named "Super User", which is per-individual; PH-style products belong to one maker. Org-level would require modeling team ownership of products, which is a separate (large) project.
- **No `users.isPro` flag.** Decoupling subscription state from identity keeps webhook writes off the high-traffic users row. The single extra read per leaderboard item is bounded by the day's launch count, so we eat it. Convex's intra-transaction read cache also makes the user-row re-read inside `isUserPro` effectively free when the same user was already loaded for the maker blurb.
- **`past_due` does NOT grant Pro.** Treating renewal failure as a grace period is friendly but invites abuse — refuse the next charge and keep getting Pro forever. Clerk retries `past_due` automatically; once it succeeds, the next webhook flips back to `active`.
- **Anonymous view tracking.** `recordView` is auth-free and rate-limited per product (60/min token bucket, capacity 10). Most viewers are signed-out (the daily leaderboard is the home page); requiring auth would torch the metric. The rate limit is what prevents trivial inflation. `throws: false` on the rate-limit call means a rate-limited request is a silent no-op, not a user-visible error.
- **CTR defined as `clicks / views` capped at 100%.** The cap is defense against a rare race where clicks bump faster than views (refresh-and-immediately-click); without it the dashboard would briefly show >100% CTR which looks like a bug. `null` when views = 0 to avoid `NaN%` on freshly-launched products.
- **Two-layer Pro gate on `/analytics`.** Server page checks `auth().has({ plan: "pro" })` and redirects free users to `/pricing` (UX). The Convex `myAnalytics` query separately calls `requirePro(ctx)` (security boundary). UI hiding alone is never enough — the data path is the actual gate.
- **`<PricingTable />` with no props.** Renders user-level plans by default in `@clerk/nextjs` 6.x. The `for="organization"` variant is not used because subscriptions are user-scoped.
- **Subscription rows are kept (soft-deleted) on cancellation.** `deleteFromClerk` patches `status: "canceled"` rather than calling `ctx.db.delete`. The active-status filter in `getActiveSubByClerkId` makes this functionally identical for gating, but preserves history for support and prevents an accidental "canceled" event followed by a renewal from losing prior subscription data.
- **Pro badge appears only next to the *primary* maker, not co-makers.** `getBySlug` looks up `isUserPro` for the primary maker and returns it as `isMakerPro`; co-makers in the `coMakers` array carry only the basic `makerBlurb` shape (no `isPro`). Badge-on-co-maker would require parallel `isUserPro` calls per co-maker (typically 0–4 extra reads per detail page) for a low-value visual: co-makers are collaborators, not the launch owner. Same product detail page already shows the primary maker's Pro badge — that's the relevant signal. If we ever change this, the change is a parallel `isUserPro` map inside `getBySlug` and adding `isPro` to `MakerBadge`'s co-maker call site.
