"use client";

import { useQuery } from "convex/react";
import { useSearchParams } from "next/navigation";
import { motion, AnimatePresence } from "framer-motion";
import Link from "next/link";
import { Rocket, SearchX } from "lucide-react";
import { SignedIn, SignedOut, SignInButton } from "@clerk/nextjs";
import { api } from "@/convex/_generated/api";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { FeedFilters } from "@/components/feed-filters";
import { ProductRow } from "@/components/product-row";
import { cn } from "@/lib/utils";

const MS_PER_DAY = 86_400_000;
const DAYS_BACK = 5;

function utcDayStart(offsetDays = 0): number {
  const d = new Date();
  const base = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  return base + offsetDays * MS_PER_DAY;
}

export function Feed() {
  const params = useSearchParams();
  const query = params.get("q")?.trim() ?? "";
  const category = params.get("category")?.trim() ?? "";
  const isFiltering = query.length > 0 || category.length > 0;

  return (
    <div className="mx-auto w-full max-w-3xl space-y-8 px-4 py-8">
      <FeedFilters />
      {isFiltering ? (
        <SearchResults query={query} category={category} />
      ) : (
        <DailyFeed />
      )}
    </div>
  );
}

function DailyFeed() {
  const today = utcDayStart(0);
  const yesterday = utcDayStart(-1);
  const pastDays = Array.from({ length: DAYS_BACK }, (_, i) =>
    utcDayStart(-2 - i),
  );

  return (
    <div className="space-y-10">
      <DaySection dayStart={today} label="Today" showEmptyCta />
      <DaySection dayStart={yesterday} label="Yesterday" />
      {pastDays.map((d) => (
        <DaySection key={d} dayStart={d} label={formatDate(d)} />
      ))}
    </div>
  );
}

function SearchResults({
  query,
  category,
}: {
  query: string;
  category: string;
}) {
  const results = useQuery(api.products.searchAndFilter, {
    query: query || undefined,
    category: category || undefined,
  });

  if (results === undefined) {
    return (
      <div className="space-y-2">
        {Array.from({ length: 4 }).map((_, i) => (
          <RowSkeleton key={i} />
        ))}
      </div>
    );
  }

  if (results.length === 0) {
    return <NoResults query={query} category={category} />;
  }

  return (
    <section>
      <ResultsHeading query={query} category={category} count={results.length} />
      <ol className="mt-4 overflow-hidden rounded-xl border border-[#0dccf2] bg-[#121214]/80 backdrop-blur-sm shadow-[0_0_15px_rgba(13,204,242,0.3)]">
        {results.map((p, i) => (
          <li
            key={p._id}
            className={cn(
              "flex items-center gap-4 p-4 transition-colors hover:bg-primary/5",
              i > 0 && "border-t border-primary/10",
            )}
          >
            <ProductRow rank={i + 1} product={p} />
          </li>
        ))}
      </ol>
    </section>
  );
}

function ResultsHeading({
  query,
  category,
  count,
}: {
  query: string;
  category: string;
  count: number;
}) {
  const label =
    query && category
      ? `“${query}” in ${category}`
      : query
        ? `“${query}”`
        : category;
  return (
    <div className="flex items-baseline gap-2">
      <h2 className="text-lg font-semibold">{label}</h2>
      <span className="text-sm text-muted-foreground">
        {count} {count === 1 ? "result" : "results"}
        {count === 50 && "+"}
      </span>
    </div>
  );
}

function NoResults({ query, category }: { query: string; category: string }) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-primary/30 bg-[#121214]/50 backdrop-blur-sm px-6 py-12 text-center shadow-[0_0_20px_rgba(13,204,242,0.05)]">
      <div className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-primary/10 shadow-[0_0_15px_rgba(13,204,242,0.2)]">
        <SearchX className="h-5 w-5 text-primary drop-shadow-[0_0_8px_rgba(13,204,242,0.5)]" />
      </div>
      <div>
        <p className="text-base font-semibold text-white">No products match</p>
        <p className="text-sm text-muted-foreground">
          Try a different {query ? "search term" : "category"}
          {query && category ? " or clear the category filter" : ""}.
        </p>
      </div>
    </div>
  );
}

function DaySection({
  dayStart,
  label,
  showEmptyCta,
}: {
  dayStart: number;
  label: string;
  showEmptyCta?: boolean;
}) {
  const products = useQuery(api.products.getDailyLeaderboard, { dayStart });

  if (products === undefined) {
    return (
      <section>
        <DayHeading label={label} count={null} />
        <div className="mt-4 space-y-2">
          {Array.from({ length: 3 }).map((_, i) => (
            <RowSkeleton key={i} />
          ))}
        </div>
      </section>
    );
  }

  // Past days with no launches are hidden; only Today shows the CTA.
  if (products.length === 0) {
    if (!showEmptyCta) return null;
    return (
      <section>
        <DayHeading label={label} count={0} />
        <EmptyTodayCta />
      </section>
    );
  }

  return (
    <section>
      <DayHeading label={label} count={products.length} />
      <ol className="mt-4 overflow-hidden rounded-xl border border-[#0dccf2] bg-[#121214]/80 backdrop-blur-sm shadow-[0_0_15px_rgba(13,204,242,0.3)]">
        <AnimatePresence initial={false}>
          {products.map((p, i) => (
            <motion.li
              key={p._id}
              layout
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={{ type: "spring", stiffness: 260, damping: 30 }}
              className={cn(
                "flex items-center gap-4 p-4 transition-colors hover:bg-primary/5",
                i > 0 && "border-t border-primary/10",
              )}
            >
              <ProductRow rank={i + 1} product={p} />
            </motion.li>
          ))}
        </AnimatePresence>
      </ol>
    </section>
  );
}

function DayHeading({
  label,
  count,
}: {
  label: string;
  count: number | null;
}) {
  const isToday = label === "Today";
  const isYesterday = label === "Yesterday";
  
  return (
    <div className="flex items-baseline gap-2">
      <h2 className={cn(
        "text-xl font-bold tracking-tight",
        isToday ? "text-[#0dccf2] drop-shadow-[0_0_8px_rgba(13,204,242,0.5)]" : 
        isYesterday ? "text-[#d946ef] drop-shadow-[0_0_8px_rgba(217,70,239,0.5)]" : 
        "text-white drop-shadow-[0_0_8px_rgba(255,255,255,0.2)]"
      )}>
        {label}
      </h2>
      {count !== null && (
        <span className="text-sm font-medium text-primary/80">
          {count} {count === 1 ? "launch" : "launches"}
        </span>
      )}
    </div>
  );
}

function RowSkeleton() {
  return (
    <div className="flex items-center gap-4 rounded-xl border border-primary/20 bg-[#121214]/80 p-4 shadow-[0_0_15px_rgba(13,204,242,0.05)]">
      <Skeleton className="h-12 w-12 rounded-md bg-primary/10" />
      <div className="flex-1 space-y-2">
        <Skeleton className="h-4 w-48 bg-primary/10" />
        <Skeleton className="h-3 w-64 bg-primary/10" />
      </div>
      <Skeleton className="h-12 w-12 rounded-md bg-primary/10" />
    </div>
  );
}

function EmptyTodayCta() {
  return (
    <div className="mt-4 flex flex-col items-center gap-4 rounded-xl border border-dashed border-[#0dccf2]/60 bg-[#121214]/30 backdrop-blur-sm px-6 py-12 text-center shadow-[0_0_20px_rgba(13,204,242,0.05)]">
      <div className="inline-flex h-14 w-14 items-center justify-center rounded-xl border-2 border-[#0dccf2] bg-transparent shadow-[0_0_15px_rgba(13,204,242,0.5),inset_0_0_10px_rgba(13,204,242,0.3)]">
        <Rocket className="h-6 w-6 text-[#0dccf2] drop-shadow-[0_0_8px_rgba(13,204,242,0.8)]" />
      </div>
      <div>
        <p className="text-base font-bold text-[#0dccf2] drop-shadow-[0_0_8px_rgba(13,204,242,0.5)]">No launches yet today</p>
        <p className="text-sm text-muted-foreground mt-0.5">
          Be the first maker to ship something today.
        </p>
      </div>
      <SignedIn>
        <Button asChild className="border-2 border-[#0dccf2] text-[#0dccf2] hover:text-[#0dccf2] bg-transparent hover:bg-[#0dccf2]/10 shadow-[0_0_15px_rgba(13,204,242,0.5),inset_0_0_10px_rgba(13,204,242,0.3)] drop-shadow-[0_0_8px_rgba(13,204,242,0.8)] hover:shadow-[0_0_20px_rgba(13,204,242,0.7),inset_0_0_15px_rgba(13,204,242,0.4)] transition-all font-bold px-6 py-5 rounded-md text-base mt-2">
          <Link href="/launch">Submit your product</Link>
        </Button>
      </SignedIn>
      <SignedOut>
        <SignInButton mode="modal">
          <Button className="border-2 border-[#0dccf2] text-[#0dccf2] hover:text-[#0dccf2] bg-transparent hover:bg-[#0dccf2]/10 shadow-[0_0_15px_rgba(13,204,242,0.5),inset_0_0_10px_rgba(13,204,242,0.3)] drop-shadow-[0_0_8px_rgba(13,204,242,0.8)] hover:shadow-[0_0_20px_rgba(13,204,242,0.7),inset_0_0_15px_rgba(13,204,242,0.4)] transition-all font-bold px-6 py-5 rounded-md text-base mt-2">Submit your product</Button>
        </SignInButton>
      </SignedOut>
    </div>
  );
}

function formatDate(utcMs: number): string {
  return new Intl.DateTimeFormat(undefined, {
    weekday: "long",
    month: "long",
    day: "numeric",
  }).format(new Date(utcMs));
}
