import { toast } from "sonner";
import { isRateLimitError } from "@convex-dev/rate-limiter";

// Maps the rate-limit name (declared in convex/rateLimits.ts) to a
// human-readable verb so the toast reads naturally.
const ACTION_LABELS: Record<string, string> = {
  upvote: "upvoting",
  createProduct: "submitting products",
  createComment: "posting comments",
};

export function toastMutationError(err: unknown, fallback: string): void {
  if (isRateLimitError(err)) {
    const action = ACTION_LABELS[err.data.name] ?? "doing that";
    toast.warning(`Slow down — too much ${action}.`, {
      description: `Try again in ${formatRetry(err.data.retryAfter)}.`,
    });
    return;
  }
  toast.error(err instanceof Error ? err.message : fallback);
}

function formatRetry(ms: number): string {
  const seconds = Math.max(1, Math.ceil(ms / 1000));
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.ceil(seconds / 60);
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.ceil(minutes / 60);
  return `${hours} hr`;
}
