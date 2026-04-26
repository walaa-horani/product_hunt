"use client";

import { useMutation } from "convex/react";
import { motion, AnimatePresence } from "framer-motion";
import { ChevronUp } from "lucide-react";
import { SignInButton, useAuth } from "@clerk/nextjs";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { cn } from "@/lib/utils";
import { toastMutationError } from "@/lib/toast-error";

export function UpvotePill({
  productId,
  count,
  voted,
  size = "sm",
}: {
  productId: Id<"products">;
  count: number;
  voted: boolean;
  size?: "sm" | "lg";
}) {
  const { isSignedIn } = useAuth();
  const toggleUpvote = useMutation(api.votes.toggleUpvote);

  const button = (
    <button
      type="button"
      onClick={() => {
        if (!isSignedIn) return;
        toggleUpvote({ productId }).catch((err) =>
          toastMutationError(err, "Could not register your vote"),
        );
      }}
      aria-pressed={voted}
      aria-label={`${count} upvotes`}
      className={cn(
        "flex flex-col items-center justify-center gap-0.5 rounded-md border transition-colors",
        size === "sm" ? "w-14 px-2 py-1.5" : "w-20 px-3 py-2.5",
        voted
          ? "border-[#0dccf2] bg-[#0dccf2]/20 text-[#0dccf2] hover:bg-[#0dccf2]/30 shadow-[0_0_15px_rgba(13,204,242,0.5)]"
          : "border-primary/20 text-white hover:bg-primary/10 hover:border-[#0dccf2]/50 hover:text-[#0dccf2]",
      )}
    >
      <ChevronUp className={size === "sm" ? "h-4 w-4" : "h-5 w-5"} />
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.span
          key={count}
          initial={{ y: -8, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: 8, opacity: 0 }}
          transition={{ type: "spring", stiffness: 400, damping: 24 }}
          className={cn(
            "font-semibold tabular-nums",
            size === "sm" ? "text-sm" : "text-base",
          )}
        >
          {count}
        </motion.span>
      </AnimatePresence>
    </button>
  );

  return isSignedIn ? button : <SignInButton mode="modal">{button}</SignInButton>;
}
