import { cn } from "@/lib/utils";

/**
 * Tiny "Sponsored" pill rendered inline next to a product's name on the
 * leaderboard, disclosing that the row is boosted because the maker is on
 * the Pro plan.
 *
 * Deliberately understated — the goal is disclosure, not visual dominance.
 * The Pro badge next to the maker (in detail / profile views) carries the
 * brand-y styling instead.
 */
export function SponsoredLabel({ className }: { className?: string }) {
  return (
    <span
      title="Boosted because the maker is a Super User"
      className={cn(
        "inline-flex items-center rounded-sm border border-amber-300/60 bg-amber-50 px-1 py-0.5",
        "text-[10px] font-medium uppercase tracking-wide text-amber-700",
        "dark:border-amber-400/30 dark:bg-amber-400/10 dark:text-amber-300",
        className,
      )}
    >
      Sponsored
    </span>
  );
}
