"use client";

import { useEffect, useRef } from "react";
import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";

/**
 * Fires `products.recordView` exactly once per mount of the product detail
 * page. A `useRef` guard prevents StrictMode's double-invoke in dev from
 * bumping the counter twice. Errors are swallowed — analytics inflation
 * is a worse failure mode than analytics drop, but neither should ever
 * surface to the user.
 */
export function ViewTracker({ productId }: { productId: Id<"products"> }) {
  const recordView = useMutation(api.products.recordView);
  const fired = useRef(false);
  useEffect(() => {
    if (fired.current) return;
    fired.current = true;
    void recordView({ productId }).catch(() => {});
  }, [productId, recordView]);
  return null;
}
