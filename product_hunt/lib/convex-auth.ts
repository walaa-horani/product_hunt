import { auth } from "@clerk/nextjs/server";

/**
 * Server-side helper for forwarding the Clerk JWT to `preloadQuery`.
 *
 * Without this, server-rendered Convex queries run anonymously, so any
 * per-viewer derived field (e.g. `hasVoted`) is wrong on first paint and
 * has to flip to its correct value after client hydration. Forwarding
 * the token lets Convex resolve `ctx.auth.getUserIdentity()` server-side.
 *
 * Returns `undefined` when no JWT is available (signed-out viewers, or
 * users whose token is mid-rotation). `preloadQuery({ token: undefined })`
 * is equivalent to anonymous, which is the correct fallback.
 */
export async function getConvexAuthToken(): Promise<string | undefined> {
  const { getToken } = await auth();
  const token = await getToken({ template: "convex" });
  return token ?? undefined;
}
