# E2E Tests

Playwright + Clerk testing helpers. Tests live in this directory; configuration in [`playwright.config.ts`](../playwright.config.ts).

## One-time setup

These tests sign in as two predetermined users on your **Clerk dev instance**. The free user is provisioned automatically the first time the suite runs. The Pro user must be subscribed once by hand because Clerk's Backend API doesn't expose a "subscribe to plan" endpoint.

### 1. Run the suite once to create the users

```bash
pnpm test:e2e
```

Some tests will fail — that's expected. The `setup` project will create:

- `e2e_free+clerk_test@example.com`
- `e2e_pro+clerk_test@example.com`

both with password `Sup3rSecret!E2E` (override via `E2E_TEST_PASSWORD` in `.env.local`).

### 2. Subscribe the Pro user to the Pro plan

Run the dev server (`pnpm dev`), open [http://localhost:3000](http://localhost:3000) in an incognito window, and:

1. Sign in as `e2e_pro+clerk_test@example.com` (verification code is always `424242`).
2. Go to `/pricing`.
3. Subscribe to the Pro plan using Stripe's test card:
   - Card: `4242 4242 4242 4242`
   - Any future expiry, any CVC, any zip.
4. Wait a few seconds for the Clerk webhook to land in Convex (visible in the Convex `subscriptions` table).
5. Sign out.

That's it — the subscription persists, so you only do this once per Clerk dev instance. From now on `pnpm test:e2e` will work end-to-end.

## Running the tests

```bash
pnpm test:e2e            # headless, list reporter
pnpm test:e2e:ui         # Playwright UI mode (recommended while authoring)
pnpm test:e2e:headed     # see the browser
pnpm test:e2e:debug      # step through with the inspector
```

A subset:

```bash
pnpm test:e2e auth.spec.ts
pnpm test:e2e -g "Pro user"
```

## What each spec covers

| File | Scope |
|------|-------|
| [`auth.setup.ts`](auth.setup.ts) | Provisions test users + saves storage state. Runs first, every run. |
| [`auth.spec.ts`](auth.spec.ts) | Signed-out home, sign-in flow, `/analytics` redirect when signed out, sign-up with `+clerk_test` email + `424242` code. |
| [`pro-vs-free.spec.ts`](pro-vs-free.spec.ts) | Free user sees Upgrade + redirected from `/analytics`; Pro user sees Analytics link + dashboard renders + Pro badge on profile. |

## How auth works in tests

Clerk dev instances treat any email matching `+clerk_test` as a test address: no real email sent, verification code is **always `424242`**. See [Clerk docs](https://clerk.com/docs/testing/test-emails-and-phones).

[`@clerk/testing/playwright`](https://clerk.com/docs/testing/playwright/overview) gives us:

- `setupClerkTestingToken({ page })` — bypasses Clerk's bot detection.
- `clerk.signIn({ page, signInParams })` — programmatic sign-in (no UI clicks).
- `clerk.signUp({ page, signUpParams })` — programmatic sign-up.

After sign-in we `page.context().storageState({ path })` the cookies + localStorage to `e2e/.auth/{free,pro}.json`. The actual specs then `test.use({ storageState })` to pick a user — no per-test sign-in cost.

## Troubleshooting

**`CLERK_SECRET_KEY is missing`** — the setup needs the dev secret key from `.env.local` (`sk_test_...`). Already in your repo, but Playwright loads it explicitly via dotenv in `playwright.config.ts`.

**Pro tests fail with "redirected to /pricing"** — the Pro user isn't actually subscribed. Repeat step 2 above.

**`webServer` timeout** — the config runs `pnpm dev` (Convex + Next together). First boot can take ~60s on cold start. Bumped to 180s in the config; if you still see timeouts, leave `pnpm dev` running in another terminal — Playwright will reuse it.

**Clerk rate-limited the test user** — you ran the sign-up test too many times. Wait a minute, or rotate the unique-suffix scheme in `auth.spec.ts`.

## Where this lives in the bigger picture

- [`PLAN.md`](../PLAN.md) §11 covers the Pro plan feature these tests guard.
- [`convex/subscriptions.ts`](../convex/subscriptions.ts) is the source of truth for `getMyStatus` (drives the header swap) and `requirePro` (drives `/analytics`'s server gate).
- [`components/site-header.tsx`](../components/site-header.tsx) renders Upgrade vs Analytics based on `useProStatus()`.
