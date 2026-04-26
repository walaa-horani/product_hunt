"use client";

import Link from "next/link";
import Image from "next/image";
import { useState } from "react";
import {
  usePreloadedQuery,
  useQuery,
  type Preloaded,
} from "convex/react";
import { ChevronUp, MessageSquare, Pencil } from "lucide-react";
import { api } from "@/convex/_generated/api";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { ProBadge } from "@/components/pro-badge";

const TABS = ["about", "launches", "upvoted"] as const;
type Tab = (typeof TABS)[number];

type ProductSummary = {
  _id: string;
  slug: string;
  name: string;
  tagline: string;
  category: string;
  upvoteCount: number;
  commentCount: number;
  thumbnailUrl: string | null;
};

export function ProfilePage({
  preloaded,
}: {
  preloaded: Preloaded<typeof api.users.getByUsername>;
}) {
  const data = usePreloadedQuery(preloaded);
  const viewer = useQuery(api.users.current);
  const [tab, setTab] = useState<Tab>("about");

  if (!data) return null;
  const isOwner = viewer?._id === data._id;

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-8">
      <ProfileHero data={data} isOwner={isOwner} />

      <nav className="border-border mt-6 flex gap-1 border-b">
        <TabButton
          active={tab === "about"}
          onClick={() => setTab("about")}
          label="About"
        />
        <TabButton
          active={tab === "launches"}
          onClick={() => setTab("launches")}
          label="Launches"
          count={data.launches.length}
        />
        <TabButton
          active={tab === "upvoted"}
          onClick={() => setTab("upvoted")}
          label="Upvoted"
          count={data.upvoted.length}
        />
      </nav>

      <div className="mt-6">
        {tab === "about" && (
          <AboutTab
            bio={data.bio}
            ownerName={data.name}
            isOwner={isOwner}
          />
        )}
        {tab === "launches" && (
          <ProductList
            items={data.launches}
            empty={
              isOwner
                ? "You haven't launched anything yet."
                : `${data.name} hasn't launched anything yet.`
            }
          />
        )}
        {tab === "upvoted" && (
          <ProductList
            items={data.upvoted}
            empty={
              isOwner
                ? "You haven't upvoted anything yet."
                : `${data.name} hasn't upvoted anything yet.`
            }
          />
        )}
      </div>
    </div>
  );
}

function ProfileHero({
  data,
  isOwner,
}: {
  data: {
    name: string;
    username: string;
    imageUrl?: string;
    isPro: boolean;
    joinedAt: number;
    launches: unknown[];
    upvoted: unknown[];
  };
  isOwner: boolean;
}) {
  return (
    <div className="flex flex-col items-start gap-6 sm:flex-row sm:items-center">
      <Avatar imageUrl={data.imageUrl} name={data.name} />
      <div className="min-w-0 flex-1">
        <h1 className="text-3xl font-bold tracking-tight inline-flex items-center gap-2">
          {data.name}
          {data.isPro && <ProBadge size="lg" />}
        </h1>
        <p className="text-muted-foreground">@{data.username}</p>
        <div className="text-muted-foreground mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
          <span>
            {data.launches.length}{" "}
            {data.launches.length === 1 ? "launch" : "launches"}
          </span>
          <span aria-hidden>·</span>
          <span>{data.upvoted.length} upvoted</span>
          <span aria-hidden>·</span>
          <span>Joined {formatJoined(data.joinedAt)}</span>
        </div>
      </div>
      {isOwner && (
        <Button asChild variant="outline">
          <Link href="/settings/profile">
            <Pencil className="h-4 w-4" />
            Edit profile
          </Link>
        </Button>
      )}
    </div>
  );
}

function Avatar({ imageUrl, name }: { imageUrl?: string; name: string }) {
  if (imageUrl) {
    // eslint-disable-next-line @next/next/no-img-element
    return (
      <img
        src={imageUrl}
        alt=""
        className="h-24 w-24 rounded-full object-cover"
      />
    );
  }
  const initial = name.trim()[0]?.toUpperCase() ?? "?";
  return (
    <div className="bg-primary text-primary-foreground flex h-24 w-24 items-center justify-center rounded-full text-3xl font-bold">
      {initial}
    </div>
  );
}

function AboutTab({
  bio,
  ownerName,
  isOwner,
}: {
  bio?: string;
  ownerName: string;
  isOwner: boolean;
}) {
  return (
    <section>
      <h2 className="font-semibold">About</h2>
      <div className="mt-2">
        {bio ? (
          <div className="bg-card rounded-xl border p-4">
            <p className="whitespace-pre-wrap text-sm leading-relaxed">{bio}</p>
          </div>
        ) : isOwner ? (
          <div className="bg-card text-muted-foreground rounded-xl border p-4 text-sm">
            <Link
              href="/settings/profile"
              className="text-foreground underline"
            >
              Add a bio
            </Link>{" "}
            to help people get a better idea of you, your skills, history, and
            talents.
          </div>
        ) : (
          <div className="bg-card text-muted-foreground rounded-xl border p-4 text-sm">
            {ownerName} hasn&apos;t added a bio yet.
          </div>
        )}
      </div>
    </section>
  );
}

function ProductList({
  items,
  empty,
}: {
  items: ProductSummary[];
  empty: string;
}) {
  if (items.length === 0) {
    return (
      <div className="bg-card rounded-xl border border-dashed px-6 py-12 text-center">
        <p className="text-muted-foreground text-sm">{empty}</p>
      </div>
    );
  }
  return (
    <ul className="overflow-hidden rounded-xl border border-border bg-card">
      {items.map((p, i) => (
        <li
          key={p._id}
          className={cn(
            "flex items-center gap-4 p-4",
            i > 0 && "border-t border-border",
          )}
        >
          <ProductRow product={p} />
        </li>
      ))}
    </ul>
  );
}

function ProductRow({ product }: { product: ProductSummary }) {
  return (
    <>
      {product.thumbnailUrl && (
        <Image
          src={product.thumbnailUrl}
          alt=""
          width={48}
          height={48}
          className="h-12 w-12 rounded-md object-cover"
        />
      )}
      <div className="min-w-0 flex-1">
        <Link
          href={`/posts/${product.slug}`}
          className="font-semibold hover:underline"
        >
          {product.name}
        </Link>
        <p className="truncate text-sm text-muted-foreground">
          {product.tagline}
        </p>
        <div className="text-muted-foreground mt-1 flex items-center gap-2 text-xs">
          <span>{product.category}</span>
          <span aria-hidden>•</span>
          <span className="inline-flex items-center gap-1">
            <MessageSquare className="h-3 w-3" /> {product.commentCount}
          </span>
        </div>
      </div>
      <div className="border-border flex w-14 flex-col items-center justify-center gap-0.5 rounded-md border px-2 py-1.5">
        <ChevronUp className="h-4 w-4" />
        <span className="text-sm font-semibold tabular-nums">
          {product.upvoteCount}
        </span>
      </div>
    </>
  );
}

function TabButton({
  active,
  onClick,
  label,
  count,
}: {
  active: boolean;
  onClick: () => void;
  label: string;
  count?: number;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "-mb-px border-b-2 px-3 py-2 text-sm font-medium transition-colors",
        active
          ? "border-foreground text-foreground"
          : "border-transparent text-muted-foreground hover:text-foreground",
      )}
    >
      {label}
      {count !== undefined && (
        <span className="text-muted-foreground ml-1 text-xs tabular-nums">
          {count}
        </span>
      )}
    </button>
  );
}

function formatJoined(ms: number): string {
  return new Intl.DateTimeFormat(undefined, {
    month: "long",
    year: "numeric",
  }).format(new Date(ms));
}
