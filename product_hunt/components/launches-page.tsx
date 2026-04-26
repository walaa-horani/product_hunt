"use client";

import Image from "next/image";
import Link from "next/link";
import { useMutation, useQuery } from "convex/react";
import { Calendar, Loader2, Plus, Rocket } from "lucide-react";
import { useState } from "react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { toastMutationError } from "@/lib/toast-error";

type Item = {
  _id: Id<"products">;
  slug: string;
  name: string;
  tagline: string;
  category: string;
  status: "draft" | "scheduled" | "launched";
  launchDayStart: number;
  upvoteCount: number;
  commentCount: number;
  thumbnailUrl: string | null;
};

const themes = {
  cyan: {
    title: "text-[#0dccf2] drop-shadow-[0_0_8px_rgba(13,204,242,0.5)]",
    box: "border-[#0dccf2] shadow-[0_0_15px_rgba(13,204,242,0.3)]",
    badge: "bg-[#0dccf2]/20 text-[#0dccf2]",
    button: "border-[#0dccf2] text-[#0dccf2] hover:bg-[#0dccf2]/10 shadow-[0_0_10px_rgba(13,204,242,0.4)]"
  },
  turquoise: {
    title: "text-[#00ffd5] drop-shadow-[0_0_8px_rgba(0,255,213,0.5)]",
    box: "border-[#00ffd5] shadow-[0_0_15px_rgba(0,255,213,0.3)]",
    badge: "bg-[#00ffd5]/20 text-[#00ffd5]",
    button: "border-[#00ffd5] text-[#00ffd5] hover:bg-[#00ffd5]/10 shadow-[0_0_10px_rgba(0,255,213,0.4)]"
  },
  magenta: {
    title: "text-[#d946ef] drop-shadow-[0_0_8px_rgba(217,70,239,0.5)]",
    box: "border-[#d946ef] shadow-[0_0_15px_rgba(217,70,239,0.3)]",
    badge: "bg-[#d946ef]/20 text-[#d946ef]",
    button: "border-[#d946ef] text-[#d946ef] hover:bg-[#d946ef]/10 shadow-[0_0_10px_rgba(217,70,239,0.4)]"
  }
};

type ThemeKeys = keyof typeof themes;

export function LaunchesPage() {
  const data = useQuery(api.products.listMine, {});

  if (data === undefined) {
    return (
      <div className="mx-auto w-full max-w-4xl space-y-6 px-4 py-8">
        <Header />
        <Skeleton className="h-32 w-full" />
        <Skeleton className="h-32 w-full" />
      </div>
    );
  }

  if (data === null) {
    return (
      <div className="mx-auto w-full max-w-4xl px-4 py-12 text-center">
        <p className="text-muted-foreground">Sign in to see your launches.</p>
      </div>
    );
  }

  const empty =
    data.drafts.length === 0 &&
    data.scheduled.length === 0 &&
    data.launched.length === 0;

  return (
    <div className="mx-auto w-full max-w-5xl space-y-8 px-4 py-8">
      <Header />
      {empty ? (
        <EmptyState />
      ) : (
        <div className="space-y-10">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <Section
              title="Drafts"
              items={data.drafts}
              emptyText="No drafts. Save something for later."
              theme="cyan"
            />
            <Section
              title="Scheduled"
              items={data.scheduled}
              emptyText="Nothing scheduled."
              theme="turquoise"
            />
          </div>
          <Section
            title="Launched"
            items={data.launched}
            emptyText="Nothing launched yet."
            theme="magenta"
          />
        </div>
      )}
    </div>
  );
}

function Header() {
  return (
    <div className="flex items-center justify-between pb-4">
      <h1 className="text-2xl sm:text-4xl font-extrabold tracking-tight">
        <span className="text-transparent" style={{ WebkitTextStroke: "1.5px #0dccf2" }}>Neon</span>{" "}
        <span className="text-white drop-shadow-[0_0_10px_rgba(255,255,255,0.4)]">My Launches Management</span>
      </h1>
      <Button asChild size="sm" className="bg-[#00ff66] text-black hover:bg-[#00ff66]/90 shadow-[0_0_20px_rgba(0,255,102,0.5)] hover:shadow-[0_0_25px_rgba(0,255,102,0.8)] font-bold px-6 py-5 rounded-lg transition-all text-base">
        <Link href="/launch">
          <Plus className="h-5 w-5 mr-1" />
          New
        </Link>
      </Button>
    </div>
  );
}

function EmptyState() {
  return (
    <div className="flex flex-col items-center gap-3 rounded-xl border border-[#0dccf2] bg-[#121214]/50 backdrop-blur-sm px-6 py-16 text-center shadow-[0_0_20px_rgba(13,204,242,0.3)]">
      <div className="inline-flex h-16 w-16 items-center justify-center rounded-full bg-primary/10 shadow-[0_0_15px_rgba(13,204,242,0.2)]">
        <Rocket className="h-8 w-8 text-primary drop-shadow-[0_0_8px_rgba(13,204,242,0.5)]" />
      </div>
      <p className="text-xl font-bold text-white tracking-tight drop-shadow-md">No products yet</p>
      <p className="text-muted-foreground text-sm max-w-xs mx-auto">
        Launch one now, schedule it for later, or stash it as a draft.
      </p>
      <Button asChild className="mt-2 bg-[#00ff66] text-black hover:bg-[#00ff66]/90 hover:shadow-[0_0_15px_rgba(0,255,102,0.6)] shadow-[0_0_10px_rgba(0,255,102,0.4)] transition-all font-semibold px-6">
        <Link href="/launch">Submit your first product</Link>
      </Button>
    </div>
  );
}

function Section({
  title,
  items,
  emptyText,
  theme,
}: {
  title: string;
  items: Item[];
  emptyText: string;
  theme: ThemeKeys;
}) {
  const t = themes[theme];

  if (items.length === 0) {
    return (
      <section className="flex-1">
        <h2 className={cn("text-2xl font-bold tracking-tight mb-3", t.title)}>{title}</h2>
        <div className={cn("rounded-xl border bg-[#121214]/80 p-5", t.box)}>
          <p className="text-muted-foreground text-sm">{emptyText}</p>
        </div>
      </section>
    );
  }

  return (
    <section className="flex-1">
      <div className="flex items-center gap-3 mb-3">
        <h2 className={cn("text-2xl font-bold tracking-tight", t.title)}>{title}</h2>
        <span className={cn("font-medium text-sm rounded-md px-2.5 py-0.5", t.badge)}>{items.length}</span>
      </div>
      <ul className="space-y-4">
        {items.map((p) => (
          <li
            key={p._id}
            className={cn(
              "overflow-hidden rounded-xl border bg-[#121214]/80 backdrop-blur-sm p-4 transition-all duration-300",
              t.box
            )}
          >
            <Row item={p} theme={theme} />
          </li>
        ))}
      </ul>
    </section>
  );
}

function Row({ item, theme }: { item: Item; theme: ThemeKeys }) {
  const [publishing, setPublishing] = useState(false);
  const publish = useMutation(api.products.publish);
  const t = themes[theme];

  async function handlePublish() {
    const confirmed = window.confirm(
      `Publish "${item.name}" now? It will appear on today's leaderboard immediately.`,
    );
    if (!confirmed) return;
    setPublishing(true);
    try {
      await publish({ productId: item._id });
    } catch (err) {
      toastMutationError(err, "Failed to publish");
    } finally {
      setPublishing(false);
    }
  }

  const editHref = `/posts/${item.slug}/edit`;
  const detailHref = item.status === "launched" ? `/posts/${item.slug}` : null;

  return (
    <div className="flex items-center gap-4">
      {item.thumbnailUrl && (
        <Image
          src={item.thumbnailUrl}
          alt=""
          width={48}
          height={48}
          className="h-14 w-14 rounded-xl object-cover border border-white/5"
        />
      )}
      <div className="min-w-0 flex-1">
        {detailHref ? (
          <Link href={detailHref} className="text-lg font-bold text-white hover:text-white/80 transition-colors drop-shadow-[0_0_2px_rgba(255,255,255,0.8)]">
            {item.name}
          </Link>
        ) : (
          <span className="text-lg font-bold text-white drop-shadow-[0_0_2px_rgba(255,255,255,0.8)]">{item.name}</span>
        )}
        <p className="truncate text-sm text-muted-foreground mt-0.5">{item.tagline}</p>
        <div className="text-muted-foreground mt-1.5 flex flex-wrap items-center gap-2 text-xs font-medium">
          <span>{item.category}</span>
          {item.status === "scheduled" && (
            <>
              <span aria-hidden>•</span>
              <span className="inline-flex items-center gap-1">
                <Calendar className="h-3.5 w-3.5" />
                {formatDay(item.launchDayStart)}
              </span>
            </>
          )}
          {item.status === "launched" && (
            <>
              <span aria-hidden>•</span>
              <span>{item.upvoteCount} upvotes</span>
              <span aria-hidden>•</span>
              <span>{item.commentCount} comments</span>
            </>
          )}
        </div>
      </div>
      <div className="flex items-center gap-3">
        {item.status !== "launched" && (
          <Button
            type="button"
            size="sm"
            onClick={handlePublish}
            disabled={publishing}
            className="bg-[#00ff66] text-black hover:bg-[#00ff66]/90 shadow-[0_0_10px_rgba(0,255,102,0.4)] transition-all font-semibold rounded-lg px-4"
          >
            {publishing ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin mr-1" />
            ) : (
              <Rocket className="h-3.5 w-3.5 mr-1.5" />
            )}
            Publish
          </Button>
        )}
        <Button asChild variant="outline" size="sm" className={cn("bg-transparent rounded-lg px-5 font-medium transition-all", t.button)}>
          <Link href={editHref}>Edit</Link>
        </Button>
      </div>
    </div>
  );
}

function formatDay(utcMs: number): string {
  return new Date(utcMs).toLocaleDateString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}
