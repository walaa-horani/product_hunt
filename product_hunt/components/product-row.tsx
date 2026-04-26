"use client";

import Link from "next/link";
import Image from "next/image";
import { MessageSquare } from "lucide-react";
import type { Id } from "@/convex/_generated/dataModel";
import { UpvotePill } from "@/components/upvote-pill";
import { SponsoredLabel } from "@/components/sponsored-label";

export type ProductRowItem = {
  _id: Id<"products">;
  name: string;
  slug: string;
  tagline: string;
  category: string;
  thumbnailUrl: string | null;
  upvoteCount: number;
  commentCount: number;
  hasVoted: boolean;
  // Optional so non-leaderboard callers (profile, search) can omit it
  // until they decide whether to surface the badge in their context.
  isMakerPro?: boolean;
};

export function ProductRow({
  rank,
  product,
}: {
  rank: number;
  product: ProductRowItem;
}) {
  return (
    <>
      <span className="w-6 text-right text-sm tabular-nums text-muted-foreground">
        {rank}
      </span>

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
        <div className="flex items-center gap-2">
          <Link
            href={`/posts/${product.slug}`}
            className="font-semibold text-white hover:text-[#0dccf2] transition-colors hover:underline drop-shadow-[0_0_2px_rgba(255,255,255,0.2)]"
          >
            {product.name}
          </Link>
          {product.isMakerPro && <SponsoredLabel />}
        </div>
        <p className="truncate text-sm text-muted-foreground">
          {product.tagline}
        </p>
        <div className="mt-1 flex items-center gap-2 text-xs text-muted-foreground">
          <span>{product.category}</span>
          <span aria-hidden>•</span>
          <span className="inline-flex items-center gap-1">
            <MessageSquare className="h-3 w-3" /> {product.commentCount}
          </span>
        </div>
      </div>

      <UpvotePill
        productId={product._id}
        count={product.upvoteCount}
        voted={product.hasVoted}
      />
    </>
  );
}
