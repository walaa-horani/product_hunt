"use client";

import { useState } from "react";
import Link from "next/link";
import { useMutation, useQuery } from "convex/react";
import { SignInButton, useAuth } from "@clerk/nextjs";
import { Send } from "lucide-react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { toastMutationError } from "@/lib/toast-error";
import { ProBadge } from "@/components/pro-badge";

const MAX_LEN = 2000;

type Comment = {
  _id: Id<"comments">;
  _creationTime: number;
  parentId: Id<"comments"> | null;
  content: string;
  userId: Id<"users">;
  author:
    | {
        _id: Id<"users">;
        name: string;
        username: string;
        imageUrl?: string;
        isPro: boolean;
      }
    | null;
};

export function CommentThread({ productId }: { productId: Id<"products"> }) {
  const comments = useQuery(api.comments.listByProduct, { productId });
  const viewer = useQuery(api.users.current);

  if (comments === undefined) {
    return <p className="text-muted-foreground text-sm">Loading comments…</p>;
  }

  const topLevels = comments.filter((c) => c.parentId === null);
  const repliesByParent = new Map<string, Comment[]>();
  for (const c of comments) {
    if (c.parentId) {
      const list = repliesByParent.get(c.parentId) ?? [];
      list.push(c);
      repliesByParent.set(c.parentId, list);
    }
  }

  return (
    <div className="space-y-6">
      <CommentForm productId={productId} />

      {topLevels.length === 0 ? (
        <p className="text-muted-foreground text-sm">
          No comments yet. Start the discussion.
        </p>
      ) : (
        <ul className="space-y-6">
          {topLevels.map((c) => {
            const replies = repliesByParent.get(c._id);
            return (
              <li key={c._id}>
                <CommentBody
                  comment={c}
                  productId={productId}
                  viewerId={viewer?._id}
                />
                {replies && replies.length > 0 && (
                  <ul className="border-border mt-3 space-y-4 border-l pl-6">
                    {replies.map((r) => (
                      <li key={r._id}>
                        <CommentBody
                          comment={r}
                          productId={productId}
                          parentForReply={c._id}
                          viewerId={viewer?._id}
                        />
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function CommentBody({
  comment,
  productId,
  parentForReply,
  viewerId,
}: {
  comment: Comment;
  productId: Id<"products">;
  // When replying to a reply, we target the top-level parent so
  // the thread stays 2 levels deep.
  parentForReply?: Id<"comments">;
  viewerId?: Id<"users">;
}) {
  const [replying, setReplying] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const removeComment = useMutation(api.comments.remove);

  const isAuthor = viewerId !== undefined && viewerId === comment.userId;

  async function handleDelete() {
    const confirmed = window.confirm(
      "Delete this comment? Replies under it will also be removed.",
    );
    if (!confirmed) return;
    setDeleting(true);
    try {
      await removeComment({ commentId: comment._id });
    } catch (err) {
      setDeleting(false);
      toastMutationError(err, "Failed to delete comment");
    }
  }

  return (
    <div>
      <div className="flex items-center gap-2">
        {comment.author ? (
          <Link
            href={`/u/${encodeURIComponent(comment.author.username)}`}
            className="flex items-center gap-2 hover:underline"
          >
            {comment.author.imageUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={comment.author.imageUrl}
                alt=""
                className="h-7 w-7 rounded-full object-cover"
              />
            ) : (
              <div className="bg-muted h-7 w-7 rounded-full" />
            )}
            <span className="text-sm font-medium inline-flex items-center gap-1">
              {comment.author.name}
              {comment.author.isPro && <ProBadge size="sm" />}
            </span>
          </Link>
        ) : (
          <>
            <div className="bg-muted h-7 w-7 rounded-full" />
            <span className="text-sm font-medium">Unknown</span>
          </>
        )}
        <span className="text-muted-foreground text-sm">
          · {relativeTime(comment._creationTime)}
        </span>
      </div>
      <p className="mt-1.5 whitespace-pre-wrap text-sm leading-relaxed">
        {comment.content}
      </p>
      <div className="mt-2 flex gap-3">
        <button
          type="button"
          onClick={() => setReplying((v) => !v)}
          className="text-muted-foreground text-xs hover:underline"
        >
          {replying ? "Cancel" : "Reply"}
        </button>
        {isAuthor && (
          <button
            type="button"
            onClick={handleDelete}
            disabled={deleting}
            className="text-muted-foreground text-xs hover:underline disabled:opacity-50"
          >
            {deleting ? "Deleting…" : "Delete"}
          </button>
        )}
      </div>
      {replying && (
        <div className="mt-2">
          <CommentForm
            productId={productId}
            parentId={parentForReply ?? comment._id}
            autoFocus
            onDone={() => setReplying(false)}
          />
        </div>
      )}
    </div>
  );
}

function CommentForm({
  productId,
  parentId,
  autoFocus,
  onDone,
}: {
  productId: Id<"products">;
  parentId?: Id<"comments">;
  autoFocus?: boolean;
  onDone?: () => void;
}) {
  const { isSignedIn } = useAuth();
  const create = useMutation(api.comments.create);
  const [content, setContent] = useState("");
  const [submitting, setSubmitting] = useState(false);

  if (!isSignedIn) {
    return (
      <div className="text-muted-foreground rounded-md border border-dashed p-4 text-sm">
        <SignInButton mode="modal">
          <button type="button" className="text-primary underline">
            Sign in
          </button>
        </SignInButton>{" "}
        to join the discussion.
      </div>
    );
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!content.trim()) return;
    setSubmitting(true);
    try {
      await create({ productId, parentId, content });
      setContent("");
      onDone?.();
    } catch (err) {
      toastMutationError(err, "Failed to post your comment");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-2">
      <Textarea
        value={content}
        onChange={(e) => setContent(e.target.value.slice(0, MAX_LEN))}
        placeholder={parentId ? "Write a reply…" : "Share your thoughts…"}
        rows={3}
        autoFocus={autoFocus}
        disabled={submitting}
      />
      <div className="flex items-center justify-between">
        <span className="text-muted-foreground text-xs">
          {content.length}/{MAX_LEN}
        </span>
        <Button
          type="submit"
          size="sm"
          disabled={submitting || !content.trim()}
        >
          <Send className="h-3.5 w-3.5" />
          {parentId ? "Reply" : "Comment"}
        </Button>
      </div>
    </form>
  );
}

function relativeTime(ms: number): string {
  const diff = Date.now() - ms;
  const minutes = Math.floor(diff / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(ms).toLocaleDateString();
}
