"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  useMutation,
  usePreloadedQuery,
  type Preloaded,
} from "convex/react";
import {
  ArrowLeft,
  Loader2,
  Rocket,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { CoMakerPicker, type CoMaker } from "@/components/co-maker-picker";
import { CATEGORIES } from "@/lib/categories";
import { resizeImage } from "@/lib/image-resize";
import { cn } from "@/lib/utils";
import { toastMutationError } from "@/lib/toast-error";

const MAX_TAGLINE = 140;
const MAX_DESCRIPTION = 2000;
const MAX_GALLERY = 6;
const ALLOWED_MIME = ["image/png", "image/jpeg", "image/webp", "image/gif"];
const MAX_INPUT_BYTES = 20 * 1024 * 1024;

export function EditProductForm({
  preloaded,
}: {
  preloaded: Preloaded<typeof api.products.getBySlug>;
}) {
  const router = useRouter();
  const product = usePreloadedQuery(preloaded);
  const generateUploadUrl = useMutation(api.products.generateUploadUrl);
  const update = useMutation(api.products.update);
  const remove = useMutation(api.products.remove);
  const publish = useMutation(api.products.publish);

  const [name, setName] = useState(product?.name ?? "");
  const [tagline, setTagline] = useState(product?.tagline ?? "");
  const [description, setDescription] = useState(product?.description ?? "");
  const [url, setUrl] = useState(product?.url ?? "");
  const [category, setCategory] = useState<string>(
    product?.category ?? CATEGORIES[0],
  );
  const [coMakers, setCoMakers] = useState<CoMaker[]>(
    product?.coMakers ?? [],
  );

  // Image edit state. Only meaningful when status !== "launched".
  const [newThumbnail, setNewThumbnail] = useState<File | null>(null);
  const [keptGalleryIds, setKeptGalleryIds] = useState<Id<"_storage">[]>(
    product?.galleryIds ?? [],
  );
  const [keptGalleryUrls, setKeptGalleryUrls] = useState<string[]>(
    product?.galleryUrls ?? [],
  );
  const [newGalleryFiles, setNewGalleryFiles] = useState<File[]>([]);

  // Reschedule (only meaningful when status === "scheduled").
  const [scheduledLocal, setScheduledLocal] = useState(
    product?.status === "scheduled" && product.launchDayStart > 0
      ? toDateTimeLocal(product.launchDayStart)
      : "",
  );

  const [saving, setSaving] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!product) return null;
  const backHref =
    product.status === "launched" ? `/posts/${product.slug}` : "/launches";
  const isUnpublished = product.status !== "launched";
  const galleryCount = keptGalleryIds.length + newGalleryFiles.length;

  async function uploadFile(file: File): Promise<Id<"_storage">> {
    const blob = await resizeImage(file);
    const postUrl = await generateUploadUrl();
    const res = await fetch(postUrl, {
      method: "POST",
      headers: { "Content-Type": blob.type },
      body: blob,
    });
    if (!res.ok) throw new Error("Upload failed");
    const { storageId } = (await res.json()) as { storageId: Id<"_storage"> };
    return storageId;
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!product) return;
    setSaving(true);
    setError(null);
    try {
      let thumbnailId: Id<"_storage"> | undefined;
      if (newThumbnail) thumbnailId = await uploadFile(newThumbnail);

      let galleryIds: Id<"_storage">[] | undefined;
      if (
        isUnpublished &&
        // Only send the gallery patch if it actually changed.
        (newGalleryFiles.length > 0 ||
          keptGalleryIds.length !== product.galleryIds.length)
      ) {
        const uploaded: Id<"_storage">[] = [];
        for (const f of newGalleryFiles) uploaded.push(await uploadFile(f));
        galleryIds = [...keptGalleryIds, ...uploaded];
      }

      let scheduledFor: number | undefined;
      if (product.status === "scheduled" && scheduledLocal) {
        const ts = Date.parse(scheduledLocal);
        if (Number.isNaN(ts)) throw new Error("Pick a valid date and time");
        // Only send if changed from existing.
        if (Math.abs(ts - product.launchDayStart) > 60_000) {
          scheduledFor = ts;
        }
      }

      await update({
        productId: product._id,
        name,
        tagline,
        description,
        url,
        category,
        coMakerIds: coMakers.map((u) => u._id),
        thumbnailId,
        galleryIds,
        scheduledFor,
      });
      router.push(backHref);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save");
      setSaving(false);
    }
  }

  async function handlePublish() {
    if (!product) return;
    const confirmed = window.confirm(
      "Publish this product now? It will appear on today's leaderboard immediately and you won't be able to change images afterwards.",
    );
    if (!confirmed) return;
    setPublishing(true);
    setError(null);
    try {
      await publish({ productId: product._id });
      router.push(`/posts/${product.slug}`);
    } catch (err) {
      toastMutationError(err, "Failed to publish");
      setPublishing(false);
    }
  }

  async function handleDelete() {
    if (!product) return;
    const confirmed = window.confirm(
      `Delete "${product.name}"? This permanently removes the product, its votes, and all its comments. Cannot be undone.`,
    );
    if (!confirmed) return;
    setDeleting(true);
    setError(null);
    try {
      await remove({ productId: product._id });
      router.push("/");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete");
      setDeleting(false);
    }
  }

  const busy = saving || publishing || deleting;

  return (
    <div className="mx-auto w-full max-w-2xl px-4 py-8">
      <Link
        href={backHref}
        className="text-muted-foreground hover:text-foreground mb-4 inline-flex items-center gap-1 text-sm"
      >
        <ArrowLeft className="h-4 w-4" />
        {product.status === "launched" ? "Back to product" : "Back to launches"}
      </Link>

      <Card>
        <CardHeader>
          <CardTitle>Edit product</CardTitle>
          {isUnpublished ? (
            <StatusBanner
              status={product.status}
              launchDayStart={product.launchDayStart}
            />
          ) : (
            <p className="text-muted-foreground text-sm">
              Update the text fields below. Thumbnail and gallery are immutable
              after launch — delete and re-launch if you need new images.
            </p>
          )}
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSave} className="space-y-5">
            <Field label="Name">
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={80}
                required
                disabled={busy}
              />
            </Field>

            <Field label="URL">
              <Input
                type="url"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                required
                disabled={busy}
              />
            </Field>

            <Field
              label="Tagline"
              hint={`${tagline.length}/${MAX_TAGLINE}`}
            >
              <Input
                value={tagline}
                onChange={(e) =>
                  setTagline(e.target.value.slice(0, MAX_TAGLINE))
                }
                required
                disabled={busy}
              />
            </Field>

            <Field
              label="Description"
              hint={`${description.length}/${MAX_DESCRIPTION}`}
            >
              <Textarea
                value={description}
                onChange={(e) =>
                  setDescription(e.target.value.slice(0, MAX_DESCRIPTION))
                }
                rows={6}
                required
                disabled={busy}
              />
            </Field>

            <Field label="Category">
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                disabled={busy}
                className="border-input bg-background focus-visible:border-ring focus-visible:ring-ring/50 flex h-9 w-full rounded-md border px-3 py-1 text-sm outline-none focus-visible:ring-[3px]"
              >
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </Field>

            {isUnpublished && (
              <>
                <Field label="Thumbnail">
                  <ThumbnailEditor
                    currentUrl={product.thumbnailUrl}
                    newFile={newThumbnail}
                    onPick={setNewThumbnail}
                    onError={setError}
                    disabled={busy}
                  />
                </Field>

                <Field
                  label="Gallery"
                  hint={`${galleryCount}/${MAX_GALLERY} images`}
                >
                  <GalleryEditor
                    keptIds={keptGalleryIds}
                    keptUrls={keptGalleryUrls}
                    newFiles={newGalleryFiles}
                    onRemoveExisting={(idx) => {
                      setKeptGalleryIds(
                        keptGalleryIds.filter((_, i) => i !== idx),
                      );
                      setKeptGalleryUrls(
                        keptGalleryUrls.filter((_, i) => i !== idx),
                      );
                    }}
                    onRemoveNew={(idx) =>
                      setNewGalleryFiles(
                        newGalleryFiles.filter((_, i) => i !== idx),
                      )
                    }
                    onAddFiles={(files) => {
                      const room = MAX_GALLERY - galleryCount;
                      setNewGalleryFiles([
                        ...newGalleryFiles,
                        ...files.slice(0, Math.max(0, room)),
                      ]);
                    }}
                    onError={setError}
                    disabled={busy}
                  />
                </Field>
              </>
            )}

            <Field label="Co-makers" hint="People who built this with you">
              <CoMakerPicker
                value={coMakers}
                onChange={setCoMakers}
                disabled={busy}
              />
            </Field>

            {product.status === "scheduled" && (
              <Field label="Scheduled launch (UTC day)">
                <Input
                  type="datetime-local"
                  value={scheduledLocal}
                  onChange={(e) => setScheduledLocal(e.target.value)}
                  disabled={busy}
                  className="max-w-xs"
                />
              </Field>
            )}

            {error && (
              <p
                role="alert"
                className="bg-destructive/10 text-destructive rounded-md px-3 py-2 text-sm"
              >
                {error}
              </p>
            )}

            <div className="flex flex-col-reverse gap-3 border-t pt-4 sm:flex-row sm:items-center sm:justify-between">
              <Button
                type="button"
                variant="destructive"
                onClick={handleDelete}
                disabled={busy}
              >
                {deleting ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Trash2 className="h-4 w-4" />
                )}
                {deleting ? "Deleting…" : "Delete product"}
              </Button>
              <div className="flex flex-wrap gap-2 sm:justify-end">
                <Button asChild variant="outline" disabled={busy}>
                  <Link href={backHref}>Cancel</Link>
                </Button>
                {isUnpublished && (
                  <Button
                    type="button"
                    variant="default"
                    onClick={handlePublish}
                    disabled={busy}
                  >
                    {publishing ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Rocket className="h-4 w-4" />
                    )}
                    {publishing ? "Publishing…" : "Publish now"}
                  </Button>
                )}
                <Button type="submit" disabled={busy} variant={isUnpublished ? "outline" : "default"}>
                  {saving && <Loader2 className="h-4 w-4 animate-spin" />}
                  {saving ? "Saving…" : "Save changes"}
                </Button>
              </div>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}

function StatusBanner({
  status,
  launchDayStart,
}: {
  status: "draft" | "scheduled" | "launched";
  launchDayStart: number;
}) {
  if (status === "draft") {
    return (
      <p className="text-muted-foreground text-sm">
        This product is a <strong>draft</strong>. Only you can see it. Click
        Publish when ready.
      </p>
    );
  }
  if (status === "scheduled") {
    const day = new Date(launchDayStart).toLocaleDateString(undefined, {
      weekday: "long",
      month: "long",
      day: "numeric",
      year: "numeric",
    });
    return (
      <p className="text-muted-foreground text-sm">
        Scheduled for <strong>{day} (UTC)</strong>. It will appear on the
        leaderboard automatically that day.
      </p>
    );
  }
  return null;
}

function ThumbnailEditor({
  currentUrl,
  newFile,
  onPick,
  onError,
  disabled,
}: {
  currentUrl: string | null;
  newFile: File | null;
  onPick: (f: File | null) => void;
  onError: (msg: string) => void;
  disabled?: boolean;
}) {
  const previewUrl = useObjectUrl(newFile);
  const url = previewUrl ?? currentUrl;

  return (
    <div className="flex items-center gap-3">
      {url ? (
        <div className="relative">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={url}
            alt=""
            className="h-20 w-20 rounded-md object-cover"
          />
          {newFile && (
            <button
              type="button"
              onClick={() => onPick(null)}
              aria-label="Revert to current"
              className="bg-background absolute -right-2 -top-2 rounded-full border p-0.5 shadow-sm"
            >
              <X className="h-3 w-3" />
            </button>
          )}
        </div>
      ) : (
        <div className="bg-muted text-muted-foreground flex h-20 w-20 items-center justify-center rounded-md">
          <Upload className="h-5 w-5" />
        </div>
      )}
      <label
        className={cn(
          "border-input hover:bg-accent inline-flex h-9 cursor-pointer items-center rounded-md border px-3 text-sm",
          disabled && "pointer-events-none opacity-50",
        )}
      >
        {newFile ? "Choose different" : "Replace thumbnail"}
        <input
          type="file"
          accept={ALLOWED_MIME.join(",")}
          className="hidden"
          disabled={disabled}
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (!f) return;
            const msg = validateClientFile(f);
            if (msg) return onError(msg);
            onPick(f);
          }}
        />
      </label>
    </div>
  );
}

function GalleryEditor({
  keptIds,
  keptUrls,
  newFiles,
  onRemoveExisting,
  onRemoveNew,
  onAddFiles,
  onError,
  disabled,
}: {
  keptIds: Id<"_storage">[];
  keptUrls: string[];
  newFiles: File[];
  onRemoveExisting: (idx: number) => void;
  onRemoveNew: (idx: number) => void;
  onAddFiles: (files: File[]) => void;
  onError: (msg: string) => void;
  disabled?: boolean;
}) {
  const total = keptIds.length + newFiles.length;
  return (
    <div className="space-y-2">
      {total > 0 && (
        <div className="grid grid-cols-3 gap-2">
          {keptUrls.map((url, i) => (
            <GalleryTile
              key={`existing-${keptIds[i]}`}
              src={url}
              onRemove={() => onRemoveExisting(i)}
              disabled={disabled}
            />
          ))}
          {newFiles.map((file, i) => (
            <NewGalleryTile
              key={`new-${i}-${file.name}`}
              file={file}
              onRemove={() => onRemoveNew(i)}
              disabled={disabled}
            />
          ))}
        </div>
      )}
      {total < MAX_GALLERY && (
        <label
          className={cn(
            "border-input hover:bg-accent inline-flex h-9 cursor-pointer items-center rounded-md border px-3 text-sm",
            disabled && "pointer-events-none opacity-50",
          )}
        >
          Add image
          <input
            type="file"
            accept={ALLOWED_MIME.join(",")}
            multiple
            className="hidden"
            disabled={disabled}
            onChange={(e) => {
              const incoming = Array.from(e.target.files ?? []);
              for (const f of incoming) {
                const msg = validateClientFile(f);
                if (msg) return onError(msg);
              }
              onAddFiles(incoming);
              e.target.value = "";
            }}
          />
        </label>
      )}
    </div>
  );
}

function GalleryTile({
  src,
  onRemove,
  disabled,
}: {
  src: string;
  onRemove: () => void;
  disabled?: boolean;
}) {
  return (
    <div className="group relative aspect-square overflow-hidden rounded-md">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt="" className="h-full w-full object-cover" />
      <button
        type="button"
        onClick={onRemove}
        disabled={disabled}
        aria-label="Remove image"
        className="bg-background absolute right-1 top-1 rounded-full border p-0.5 opacity-0 shadow-sm transition-opacity group-hover:opacity-100"
      >
        <X className="h-3 w-3" />
      </button>
    </div>
  );
}

function NewGalleryTile({
  file,
  onRemove,
  disabled,
}: {
  file: File;
  onRemove: () => void;
  disabled?: boolean;
}) {
  const url = useObjectUrl(file);
  if (!url) return null;
  return <GalleryTile src={url} onRemove={onRemove} disabled={disabled} />;
}

function useObjectUrl(file: File | null): string | null {
  const url = useMemo(
    () => (file ? URL.createObjectURL(file) : null),
    [file],
  );
  useEffect(() => {
    return () => {
      if (url) URL.revokeObjectURL(url);
    };
  }, [url]);
  return url;
}

function validateClientFile(file: File): string | null {
  if (!ALLOWED_MIME.includes(file.type)) {
    return "Use PNG, JPEG, WebP, or GIF";
  }
  if (file.size > MAX_INPUT_BYTES) {
    const mb = Math.round(MAX_INPUT_BYTES / 1024 / 1024);
    return `Image must be under ${mb} MB before upload`;
  }
  return null;
}

function toDateTimeLocal(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, "0");
  return (
    `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` +
    `T${pad(d.getHours())}:${pad(d.getMinutes())}`
  );
}

function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <label className="block space-y-1.5">
      <div className="flex items-baseline justify-between">
        <span className="text-sm font-medium">{label}</span>
        {hint && (
          <span className="text-muted-foreground text-xs tabular-nums">
            {hint}
          </span>
        )}
      </div>
      {children}
    </label>
  );
}
