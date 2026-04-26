"use client";

import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";

/**
 * Reads the viewer's plan from the Convex subscriptions query.
 *
 * Returns:
 *   - `{ isPro: false, isLoading: true }`  while the query is in-flight
 *   - `{ isPro: false, isLoading: false }` for signed-out or free users
 *   - `{ isPro: true, isLoading: false }`  for active Pro subscribers
 *
 * Prefer this over `useUser().has({ plan })` from Clerk for in-app gating
 * because the Convex row reflects webhook-derived state that survives
 * JWT cache lag (e.g. immediately after subscription, before the JWT is
 * refreshed). For purely cosmetic Clerk components like `<Protect>`, the
 * Clerk-native check is fine.
 */
export function useProStatus(): { isPro: boolean; isLoading: boolean } {
  const status = useQuery(api.subscriptions.getMyStatus);
  if (status === undefined) return { isPro: false, isLoading: true };
  return { isPro: status?.plan === "pro", isLoading: false };
}
