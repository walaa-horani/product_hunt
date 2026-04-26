import { Sparkles } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Visual badge that marks a user as a Super User (Pro). Renders inline
 * next to a name so it can sit beside avatars, comment authors, and
 * profile headers without extra layout work.
 *
 * Three sizes match the contexts where it's used:
 *   - sm: comment author lines, leaderboard rows
 *   - md: product detail maker section, profile hero subtitle
 *   - lg: profile hero next to the display name
 */
export function ProBadge({
  size = "sm",
  className,
}: {
  size?: "sm" | "md" | "lg";
  className?: string;
}) {
  const dims =
    size === "lg"
      ? "px-2 py-0.5 text-xs gap-1"
      : size === "md"
        ? "px-1.5 py-0.5 text-[11px] gap-0.5"
        : "px-1.5 py-0 text-[10px] gap-0.5";
  const icon =
    size === "lg" ? "h-3.5 w-3.5" : size === "md" ? "h-3 w-3" : "h-2.5 w-2.5";
  return (
    <span
      title="Super User — Pro subscriber"
      className={cn(
        "inline-flex items-center rounded-full font-semibold uppercase tracking-wide",
        "bg-gradient-to-r from-amber-400 to-orange-500 text-white shadow-sm",
        "leading-none align-middle",
        dims,
        className,
      )}
    >
      <Sparkles className={icon} aria-hidden />
      Pro
    </span>
  );
}
