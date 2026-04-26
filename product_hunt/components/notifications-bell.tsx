"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useMutation, useQuery } from "convex/react";
import { Bell, Check, MessageSquare, Reply, Users } from "lucide-react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { cn } from "@/lib/utils";
import { toastMutationError } from "@/lib/toast-error";

type NotificationType = "comment" | "reply" | "co_maker";

type Notification = {
  _id: Id<"notifications">;
  _creationTime: number;
  type: NotificationType;
  readAt?: number;
  actor: {
    _id: Id<"users">;
    name: string;
    username: string;
    imageUrl?: string;
  };
  product: {
    _id: Id<"products">;
    name: string;
    slug: string;
  };
  commentId?: Id<"comments">;
};

export function NotificationsBell() {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  // The badge needs to update live, so unreadCount subscribes always.
  // The full list is only useful once the popover opens, so it's lazy.
  const [hasOpened, setHasOpened] = useState(false);
  const unread = useQuery(api.notifications.unreadCount, {});
  const notifications = useQuery(
    api.notifications.list,
    hasOpened ? {} : "skip",
  );
  const markRead = useMutation(api.notifications.markRead);
  const markAllRead = useMutation(api.notifications.markAllRead);

  useEffect(() => {
    function onDown(e: MouseEvent) {
      if (!containerRef.current?.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, []);

  function toggle() {
    setHasOpened(true);
    setOpen((v) => !v);
  }

  function handleItemClick(n: Notification) {
    setOpen(false);
    if (n.readAt === undefined) {
      markRead({ id: n._id }).catch((err) =>
        toastMutationError(err, "Could not mark notification read"),
      );
    }
  }

  function handleMarkAll() {
    markAllRead({}).catch((err) =>
      toastMutationError(err, "Could not mark all read"),
    );
  }

  const badgeCount = unread ?? 0;

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={toggle}
        aria-label={
          badgeCount > 0
            ? `Notifications, ${badgeCount} unread`
            : "Notifications"
        }
        className="hover:bg-accent relative inline-flex h-8 w-8 items-center justify-center rounded-md"
      >
        <Bell className="h-4 w-4" />
        {badgeCount > 0 && (
          <span className="bg-primary text-primary-foreground absolute -right-1 -top-1 inline-flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] font-semibold leading-none">
            {badgeCount > 9 ? "9+" : badgeCount}
          </span>
        )}
      </button>

      {open && (
        <div className="bg-popover absolute right-0 z-40 mt-2 w-80 max-w-[calc(100vw-2rem)] overflow-hidden rounded-md border shadow-lg">
          <div className="flex items-center justify-between border-b px-3 py-2">
            <span className="text-sm font-semibold">Notifications</span>
            {notifications && notifications.some((n) => !n.readAt) && (
              <button
                type="button"
                onClick={handleMarkAll}
                className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1 text-xs"
              >
                <Check className="h-3 w-3" />
                Mark all read
              </button>
            )}
          </div>

          <div className="max-h-96 overflow-auto">
            {notifications === undefined ? (
              <div className="text-muted-foreground px-3 py-6 text-center text-sm">
                Loading…
              </div>
            ) : notifications.length === 0 ? (
              <div className="text-muted-foreground px-3 py-6 text-center text-sm">
                You&apos;re all caught up.
              </div>
            ) : (
              <ul>
                {notifications.map((n) => (
                  <li key={n._id}>
                    <NotificationRow
                      notification={n}
                      onClick={() => handleItemClick(n)}
                    />
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function NotificationRow({
  notification,
  onClick,
}: {
  notification: Notification;
  onClick: () => void;
}) {
  const { actor, product, type, commentId, readAt, _creationTime } = notification;
  const href = commentId
    ? `/posts/${product.slug}#comment-${commentId}`
    : `/posts/${product.slug}`;
  const verb = VERBS[type];
  const Icon = ICONS[type];

  return (
    <Link
      href={href}
      onClick={onClick}
      className={cn(
        "hover:bg-accent flex items-start gap-3 px-3 py-2.5",
        readAt === undefined && "bg-accent/40",
      )}
    >
      <div className="relative mt-0.5">
        {actor.imageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={actor.imageUrl}
            alt=""
            className="h-8 w-8 rounded-full object-cover"
          />
        ) : (
          <div className="bg-muted h-8 w-8 rounded-full" />
        )}
        <span className="bg-background absolute -bottom-1 -right-1 inline-flex h-4 w-4 items-center justify-center rounded-full border">
          <Icon className="h-2.5 w-2.5" />
        </span>
      </div>
      <div className="min-w-0 flex-1 text-sm">
        <p className="leading-snug">
          <span className="font-medium">{actor.name}</span>{" "}
          <span className="text-muted-foreground">{verb}</span>{" "}
          <span className="font-medium">{product.name}</span>
        </p>
        <p className="text-muted-foreground mt-0.5 text-xs">
          {relativeTime(_creationTime)}
        </p>
      </div>
      {readAt === undefined && (
        <span
          aria-label="Unread"
          className="bg-primary mt-2 h-2 w-2 shrink-0 rounded-full"
        />
      )}
    </Link>
  );
}

const VERBS: Record<NotificationType, string> = {
  comment: "commented on",
  reply: "replied to your comment on",
  co_maker: "tagged you as a co-maker on",
};

const ICONS: Record<NotificationType, typeof MessageSquare> = {
  comment: MessageSquare,
  reply: Reply,
  co_maker: Users,
};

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
