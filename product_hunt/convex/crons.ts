import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

// Hourly: clean up storage objects from failed or abandoned uploads.
// Successful product deletes already cascade their storage; this catches
// the "uploaded but never created" case (closed tab, server validation
// failure, etc).
crons.cron(
  "sweep orphan storage",
  "0 * * * *",
  internal.integrity.sweepOrphanStorage,
);

// Daily at 04:00 UTC: verify denormalized counters match underlying
// rows. In normal operation drift is impossible (transactional updates),
// so any non-zero result indicates a real bug or out-of-band write —
// the function logs each repair so operators can investigate.
crons.cron(
  "audit and repair counters",
  "0 4 * * *",
  internal.integrity.dailyIntegrityCheck,
);

export default crons;
