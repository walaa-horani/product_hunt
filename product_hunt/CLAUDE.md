<!-- convex-ai-start -->
This project uses [Convex](https://convex.dev) as its backend.

When working on Convex code, **always read `convex/_generated/ai/guidelines.md` first** for important guidelines on how to correctly use Convex APIs and patterns. The file contains rules that override what you may have learned about Convex from training data.

Convex agent skills for common tasks can be installed by running `npx convex ai-files install`.
<!-- convex-ai-end -->

## Project: Product Hunt clone

Stack: Next.js 16 (App Router) + Convex + Clerk + Tailwind v4 + Shadcn UI + Framer Motion.

**Read [PLAN.md](product_hunt/PLAN.md) before doing any non-trivial work in this repo.** It is the canonical reference for:

- Current build status — every spec item and polish task is marked `✅` / `❌` / deferred with a trigger condition.
- Schema design (`convex/schema.ts`) and the rationale behind each table and index.
- Security model: rate limiting, server-side ownership checks, input sanitization, idempotency, and counter integrity.
- File map of every meaningful file with a one-line purpose.
- Decisions log — short rationale for choices that future-you will second-guess.
- Operational notes — env vars, webhook setup, deployment, cron jobs.

When picking up work mid-stream, the §7 Roadmap in PLAN.md is the to-do list. Tick items off there as features land — keep PLAN.md as the single source of truth for project status.
