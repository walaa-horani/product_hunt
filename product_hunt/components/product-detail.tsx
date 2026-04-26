"use client";

import Image from "next/image";
import Link from "next/link";
import {
  usePreloadedQuery,
  useMutation,
  useQuery,
  type Preloaded,
} from "convex/react";
import { ExternalLink, Pencil } from "lucide-react";
import { api } from "@/convex/_generated/api";
import { Button } from "@/components/ui/button";
import { UpvotePill } from "@/components/upvote-pill";
import { CommentThread } from "@/components/comment-thread";
import { ProBadge } from "@/components/pro-badge";
import { ViewTracker } from "@/components/view-tracker";

export function ProductDetail({
  preloaded,
}: {
  preloaded: Preloaded<typeof api.products.getBySlug>;
}) {
  const product = usePreloadedQuery(preloaded);
  const viewer = useQuery(api.users.current);
  const recordClick = useMutation(api.products.recordClick);

  if (!product) return null;
  const isMaker = viewer?._id === product.maker?._id;

  const handleVisitClick = () => {
    void recordClick({ productId: product._id }).catch(() => {});
  };

  return (
    <div className="mx-auto w-full max-w-3xl space-y-10 px-4 py-8">
      <ViewTracker productId={product._id} />
      <header className="flex items-start gap-4">
        {product.thumbnailUrl && (
          <Image
            src={product.thumbnailUrl}
            alt=""
            width={80}
            height={80}
            className="h-20 w-20 rounded-xl border object-cover"
          />
        )}
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-bold tracking-tight">{product.name}</h1>
          <p className="text-muted-foreground mt-1">{product.tagline}</p>
          <div className="mt-3 flex flex-wrap items-center gap-3 text-sm">
            <a
              href={product.url}
              target="_blank"
              rel="noopener noreferrer"
              onClick={handleVisitClick}
              className="hover:bg-accent inline-flex items-center gap-1 rounded-md border px-3 py-1.5"
            >
              Visit <ExternalLink className="h-3.5 w-3.5" />
            </a>
            {isMaker && (
              <Button asChild variant="outline" size="sm">
                <Link href={`/posts/${product.slug}/edit`}>
                  <Pencil className="h-3.5 w-3.5" />
                  Edit
                </Link>
              </Button>
            )}
            <span className="text-muted-foreground">{product.category}</span>
          </div>
        </div>
        <UpvotePill
          productId={product._id}
          count={product.upvoteCount}
          voted={product.hasVoted}
          size="lg"
        />
      </header>

      <section>
        <p className="whitespace-pre-wrap leading-relaxed">
          {product.description}
        </p>
      </section>

      {product.galleryUrls.length > 0 && (
        <section>
          <h2 className="text-muted-foreground mb-3 text-xs font-semibold uppercase tracking-wide">
            Gallery
          </h2>
          <div className="grid grid-cols-2 gap-3">
            {product.galleryUrls.map((url, i) => (
              <div
                key={i}
                className="relative aspect-video w-full overflow-hidden rounded-lg border"
              >
                <Image
                  src={url}
                  alt=""
                  fill
                  sizes="(max-width: 768px) 50vw, 384px"
                  className="object-cover"
                />
              </div>
            ))}
          </div>
        </section>
      )}

      {product.maker && (
        <section className="bg-card rounded-xl border p-4">
          <h2 className="text-muted-foreground mb-3 text-xs font-semibold uppercase tracking-wide">
            {product.coMakers.length > 0 ? "Makers" : "Maker"}
          </h2>
          <div className="flex flex-wrap gap-4">
            <MakerBadge maker={product.maker} isPro={product.isMakerPro} />
            {product.coMakers.map((m) => (
              <MakerBadge key={m._id} maker={m} />
            ))}
          </div>
        </section>
      )}

      <section>
        <h2 className="text-muted-foreground mb-3 text-xs font-semibold uppercase tracking-wide">
          Discussion
        </h2>
        <CommentThread productId={product._id} />
      </section>
    </div>
  );
}

function MakerBadge({
  maker,
  isPro,
}: {
  maker: {
    _id: string;
    name: string;
    username: string;
    imageUrl?: string;
  };
  isPro?: boolean;
}) {
  return (
    <Link
      href={`/u/${encodeURIComponent(maker.username)}`}
      className="flex items-center gap-2 rounded-md hover:bg-accent px-1 -mx-1"
    >
      {maker.imageUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={maker.imageUrl}
          alt=""
          className="h-8 w-8 rounded-full object-cover"
        />
      ) : (
        <div className="bg-muted h-8 w-8 rounded-full" />
      )}
      <div>
        <div className="text-sm font-medium flex items-center gap-1.5">
          {maker.name}
          {isPro && <ProBadge size="sm" />}
        </div>
        <div className="text-muted-foreground text-xs">@{maker.username}</div>
      </div>
    </Link>
  );
}
