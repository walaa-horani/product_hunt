"use client";

import { useEffect, useMemo, useState } from "react";
import { useMutation } from "convex/react";
import { useRouter } from "next/navigation";
import { Loader2, Upload, X } from "lucide-react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { resizeImage } from "@/lib/image-resize";
import { cn } from "@/lib/utils";
import { CATEGORIES } from "@/lib/categories";
import { CoMakerPicker, type CoMaker } from "@/components/co-maker-picker";

const ALLOWED_MIME = ["image/png", "image/jpeg", "image/webp", "image/gif"];
// Pre-resize input cap. Actual uploaded bytes will be much smaller.
const MAX_INPUT_BYTES = 20 * 1024 * 1024;
const MAX_GALLERY = 6;
const MAX_TAGLINE = 140;
const MAX_DESCRIPTION = 2000;

export function LaunchForm() {
  const router = useRouter();
  const generateUploadUrl = useMutation(api.products.generateUploadUrl);
  const create = useMutation(api.products.create);

  const [name, setName] = useState("");
  const [tagline, setTagline] = useState("");
  const [description, setDescription] = useState("");
  const [url, setUrl] = useState("");
  const [category, setCategory] = useState<string>(CATEGORIES[0]);
  const [thumbnail, setThumbnail] = useState<File | null>(null);
  const [gallery, setGallery] = useState<File[]>([]);
  const [coMakers, setCoMakers] = useState<CoMaker[]>([]);
  const [lifecycle, setLifecycle] = useState<"launched" | "scheduled" | "draft">(
    "launched",
  );
  // Default scheduled date = tomorrow at 09:00 local time. Stored as the
  // <input type="datetime-local"> string format so React controls the input.
  const [scheduledLocal, setScheduledLocal] = useState(defaultScheduleString);

  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!thumbnail) return setError("Thumbnail is required");

    let scheduledFor: number | undefined;
    if (lifecycle === "scheduled") {
      const ts = Date.parse(scheduledLocal);
      if (Number.isNaN(ts)) return setError("Pick a valid date and time");
      scheduledFor = ts;
    }

    setSubmitting(true);
    try {
      const thumbnailId = await uploadFile(thumbnail);
      const galleryIds: Id<"_storage">[] = [];
      for (const f of gallery) galleryIds.push(await uploadFile(f));

      const { slug } = await create({
        name,
        tagline,
        description,
        url,
        category,
        thumbnailId,
        galleryIds,
        coMakerIds: coMakers.map((u) => u._id),
        status: lifecycle,
        scheduledFor,
      });

      // Drafts/scheduled go to the manage page, not the (still-private) detail.
      router.push(lifecycle === "launched" ? `/posts/${slug}` : "/launches");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong");
      setSubmitting(false);
    }
  }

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

  return (
    <div className="mx-auto w-full max-w-2xl px-4 py-8 relative">
      <div className="fixed inset-0 -z-10 bg-[#0a0a0f] bg-[linear-gradient(to_right,#a855f715_1px,transparent_1px),linear-gradient(to_bottom,#a855f715_1px,transparent_1px)] bg-[size:40px_40px]"></div>
      <Card className="border-[#a855f7] bg-[#1a1a24] shadow-[0_0_40px_rgba(168,85,247,0.4)] text-white">
        <CardHeader>
          <CardTitle className="text-xl font-bold tracking-tight">Neon Product Hunt</CardTitle>
          <p className="text-gray-400 text-sm">
            Share what you've built. Be concise and specific.
          </p>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-6">
            <Field label="Name" required>
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Neon AI Tool"
                maxLength={80}
                required
                className="border-[#a855f7]/50 bg-[#27272a]/50 text-white focus-visible:border-[#00f0ff] focus-visible:ring-0 focus-visible:shadow-[0_0_15px_#00f0ff]"
              />
            </Field>

            <Field label="URL" required hint="Where users can try it">
              <Input
                type="url"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="https://example.com"
                required
                className="border-[#a855f7]/50 bg-[#27272a]/50 text-white focus-visible:border-[#00f0ff] focus-visible:ring-0 focus-visible:shadow-[0_0_15px_#00f0ff]"
              />
            </Field>

            <Field
              label="Tagline"
              required
              hint={`${tagline.length}/${MAX_TAGLINE}`}
            >
              <Input
                value={tagline}
                onChange={(e) => setTagline(e.target.value.slice(0, MAX_TAGLINE))}
                placeholder="One sentence. What does it do?"
                required
                className="border-[#a855f7]/50 bg-[#27272a]/50 text-white focus-visible:border-[#00f0ff] focus-visible:ring-0 focus-visible:shadow-[0_0_15px_#00f0ff]"
              />
            </Field>

            <Field
              label="Description"
              required
              hint={`${description.length}/${MAX_DESCRIPTION}`}
            >
              <Textarea
                value={description}
                onChange={(e) =>
                  setDescription(e.target.value.slice(0, MAX_DESCRIPTION))
                }
                placeholder="What problem does it solve? Who is it for?"
                rows={3}
                required
                className="border-[#a855f7]/50 bg-[#27272a]/50 text-white focus-visible:border-[#00f0ff] focus-visible:ring-0 focus-visible:shadow-[0_0_15px_#00f0ff]"
              />
            </Field>

            <Field label="Category" required>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="flex h-9 w-full rounded-md border border-[#a855f7]/50 bg-[#27272a]/50 px-3 py-1 text-sm text-white outline-none focus-visible:border-[#00f0ff] focus-visible:shadow-[0_0_15px_#00f0ff]"
              >
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </Field>

            <Field label="Thumbnail" required hint="Square works best">
              <ThumbnailPicker file={thumbnail} onChange={setThumbnail} onError={setError} />
            </Field>

            <Field
              label="Gallery"
              hint={`${gallery.length}/${MAX_GALLERY} images, optional`}
            >
              <GalleryPicker files={gallery} onChange={setGallery} onError={setError} />
            </Field>

            <Field
              label="Co-makers"
              hint="People who built this with you, optional"
            >
              <CoMakerPicker value={coMakers} onChange={setCoMakers} disabled={submitting} />
            </Field>

            <fieldset className="space-y-2 mt-4">
              <legend className="text-sm font-medium mb-2">When to launch</legend>
              <LifecycleOption
                value="launched"
                checked={lifecycle === "launched"}
                onChange={setLifecycle}
                title="Launch now"
                description="Goes live immediately and joins today's leaderboard."
              />
              <LifecycleOption
                value="scheduled"
                checked={lifecycle === "scheduled"}
                onChange={setLifecycle}
                title="Schedule for later"
                description="Appears on the leaderboard automatically on the chosen day."
              >
                <Input
                  type="datetime-local"
                  value={scheduledLocal}
                  onChange={(e) => setScheduledLocal(e.target.value)}
                  disabled={lifecycle !== "scheduled" || submitting}
                  className="mt-2 max-w-xs border-[#a855f7]/50 bg-[#27272a]/50 text-white focus-visible:border-[#00f0ff] focus-visible:shadow-[0_0_15px_#00f0ff]"
                />
              </LifecycleOption>
              <LifecycleOption
                value="draft"
                checked={lifecycle === "draft"}
                onChange={setLifecycle}
                title="Save as draft"
                description="Keep it private. Publish from /launches when you're ready."
              />
            </fieldset>

            {error && (
              <p
                role="alert"
                className="bg-red-500/10 text-red-500 border border-red-500/50 rounded-md px-3 py-2 text-sm shadow-[0_0_10px_rgba(239,68,68,0.2)]"
              >
                {error}
              </p>
            )}

            <Button type="submit" disabled={submitting} className="w-full bg-[#ff00ff] text-white hover:bg-[#ff00ff]/80 shadow-[0_0_20px_rgba(255,0,255,0.6)] transition-all font-medium mt-6 h-10 rounded-md">
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin mr-2" />
                  {SUBMITTING_LABEL[lifecycle]}
                </>
              ) : (
                SUBMIT_LABEL[lifecycle]
              )}
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}

function Field({
  label,
  hint,
  required,
  children,
}: {
  label: string;
  hint?: string;
  required?: boolean;
  children: React.ReactNode;
}) {
  return (
    <label className="block space-y-1.5">
      <div className="flex items-baseline justify-between mb-1">
        <span className="text-sm font-medium text-gray-200">
          {label}
          {required && <span className="text-red-500"> *</span>}
        </span>
        {hint && <span className="text-gray-400 text-xs">{hint}</span>}
      </div>
      {children}
    </label>
  );
}

function ThumbnailPicker({
  file,
  onChange,
  onError,
}: {
  file: File | null;
  onChange: (f: File | null) => void;
  onError: (msg: string) => void;
}) {
  const previewUrl = useObjectUrl(file);

  return (
    <div className="flex items-center gap-3">
      {previewUrl ? (
        <div className="relative">
          <img
            src={previewUrl}
            alt=""
            className="h-20 w-20 rounded-md object-cover"
          />
          <button
            type="button"
            onClick={() => onChange(null)}
            aria-label="Remove thumbnail"
            className="bg-background absolute -right-2 -top-2 rounded-full border p-0.5 shadow-sm"
          >
            <X className="h-3 w-3" />
          </button>
        </div>
      ) : (
        <div className="bg-muted text-muted-foreground flex h-20 w-20 items-center justify-center rounded-md">
          <Upload className="h-5 w-5" />
        </div>
      )}

      <label
        className={cn(
          "border-[#a855f7]/50 text-[#a855f7] hover:bg-[#a855f7]/10 hover:shadow-[0_0_10px_rgba(168,85,247,0.2)] inline-flex h-9 cursor-pointer items-center rounded-md border px-4 text-sm transition-all",
        )}
      >
        Choose file
        <input
          type="file"
          accept={ALLOWED_MIME.join(",")}
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (!f) return;
            const msg = validateClientFile(f);
            if (msg) return onError(msg);
            onChange(f);
          }}
        />
      </label>
    </div>
  );
}

function GalleryPicker({
  files,
  onChange,
  onError,
}: {
  files: File[];
  onChange: (f: File[]) => void;
  onError: (msg: string) => void;
}) {
  return (
    <div className="space-y-2">
      {files.length > 0 && (
        <div className="grid grid-cols-3 gap-2">
          {files.map((f, i) => (
            <GalleryTile
              key={`${f.name}-${i}`}
              file={f}
              onRemove={() => onChange(files.filter((_, j) => j !== i))}
            />
          ))}
        </div>
      )}
      {files.length < MAX_GALLERY && (
        <label className="border-[#a855f7]/50 text-[#a855f7] hover:bg-[#a855f7]/10 hover:shadow-[0_0_10px_rgba(168,85,247,0.2)] inline-flex h-9 cursor-pointer items-center rounded-md border px-4 text-sm transition-all">
          Add image
          <input
            type="file"
            accept={ALLOWED_MIME.join(",")}
            multiple
            className="hidden"
            onChange={(e) => {
              const incoming = Array.from(e.target.files ?? []);
              for (const f of incoming) {
                const msg = validateClientFile(f);
                if (msg) return onError(msg);
              }
              const next = [...files, ...incoming].slice(0, MAX_GALLERY);
              onChange(next);
              // Reset the input so re-selecting the same file still fires onChange.
              e.target.value = "";
            }}
          />
        </label>
      )}
    </div>
  );
}

function GalleryTile({ file, onRemove }: { file: File; onRemove: () => void }) {
  const url = useObjectUrl(file);
  return (
    <div className="group relative aspect-square overflow-hidden rounded-md">
      {url && <img src={url} alt="" className="h-full w-full object-cover" />}
      <button
        type="button"
        onClick={onRemove}
        aria-label="Remove image"
        className="bg-background absolute right-1 top-1 rounded-full border p-0.5 opacity-0 shadow-sm transition-opacity group-hover:opacity-100"
      >
        <X className="h-3 w-3" />
      </button>
    </div>
  );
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

function LifecycleOption({
  value,
  checked,
  onChange,
  title,
  description,
  children,
}: {
  value: "launched" | "scheduled" | "draft";
  checked: boolean;
  onChange: (v: "launched" | "scheduled" | "draft") => void;
  title: string;
  description: string;
  children?: React.ReactNode;
}) {
  return (
    <label
      className="block cursor-pointer py-1"
    >
      <div className="flex items-center gap-3">
        <div className="relative flex items-center justify-center h-4 w-4">
          <input
            type="radio"
            name="lifecycle"
            value={value}
            checked={checked}
            onChange={() => onChange(value)}
            className="peer appearance-none h-4 w-4 rounded-full border border-gray-500 checked:border-[#a855f7] checked:bg-transparent transition-all outline-none"
          />
          <div className="absolute inset-0 m-auto h-2 w-2 rounded-full bg-[#a855f7] scale-0 peer-checked:scale-100 transition-transform pointer-events-none" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-sm font-medium text-gray-200">{title}</div>
          <div className="text-gray-400 text-xs">{description}</div>
          {children}
        </div>
      </div>
    </label>
  );
}

const SUBMIT_LABEL: Record<"launched" | "scheduled" | "draft", string> = {
  launched: "Launch",
  scheduled: "Schedule launch",
  draft: "Save draft",
};

const SUBMITTING_LABEL: Record<"launched" | "scheduled" | "draft", string> = {
  launched: "Launching…",
  scheduled: "Scheduling…",
  draft: "Saving…",
};

// Tomorrow at 09:00 local time, formatted for <input type="datetime-local">.
const defaultScheduleString = (() => {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  d.setHours(9, 0, 0, 0);
  // Format YYYY-MM-DDTHH:mm in local time, no timezone suffix.
  const pad = (n: number) => String(n).padStart(2, "0");
  return (
    `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` +
    `T${pad(d.getHours())}:${pad(d.getMinutes())}`
  );
})();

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
