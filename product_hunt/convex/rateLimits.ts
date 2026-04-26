import { RateLimiter, MINUTE, HOUR } from "@convex-dev/rate-limiter";
import { components } from "./_generated/api";

// All limits are keyed per-user (via users._id) — a global limit would
// punish well-behaved users for someone else's spam.
//
// `token bucket` allows brief bursts up to `capacity` then steady `rate`/`period`.
// `fixed window` is simpler and right for "N per hour, no bursting" cases.
export const rateLimiter = new RateLimiter(components.rateLimiter, {
  // Enthusiastic browsing is fine; bots are not.
  upvote: { kind: "token bucket", rate: 30, period: MINUTE, capacity: 5 },
  // Real Product Hunt allows 1 launch per maker per day. 3/hour is generous
  // for tests but blocks "submit 100 products in a minute".
  createProduct: { kind: "fixed window", rate: 3, period: HOUR },
  // Discussion-friendly cap.
  createComment: { kind: "token bucket", rate: 20, period: MINUTE, capacity: 5 },
  // Anonymous; keyed by productId so a single bot hammering one product
  // can't inflate metrics for another. The limit is per product, not per
  // user, because most viewers are signed out and we have no per-IP key.
  recordView: { kind: "token bucket", rate: 60, period: MINUTE, capacity: 10 },
  recordClick: { kind: "token bucket", rate: 60, period: MINUTE, capacity: 10 },
});
