"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useMutation, useQuery } from "convex/react";
import { ArrowLeft, Loader2 } from "lucide-react";
import { api } from "@/convex/_generated/api";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

const MAX_BIO_LEN = 500;

export function EditProfileForm() {
  const router = useRouter();
  const me = useQuery(api.users.current);
  const updateProfile = useMutation(api.users.updateMyProfile);

  const [bio, setBio] = useState("");
  const [hydrated, setHydrated] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Hydrate once from server state. Subsequent server-side bio changes
  // (e.g., webhook) shouldn't clobber what the user is currently typing.
  useEffect(() => {
    if (me && !hydrated) {
      setBio(me.bio ?? "");
      setHydrated(true);
    }
  }, [me, hydrated]);

  if (me === undefined) return <FormSkeleton />;
  if (me === null) {
    // Middleware should prevent us getting here, but be defensive.
    return (
      <div className="mx-auto w-full max-w-2xl px-4 py-8">
        <p className="text-muted-foreground">Sign in to edit your profile.</p>
      </div>
    );
  }

  const profileHref = `/u/${encodeURIComponent(me.username)}`;

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await updateProfile({ bio });
      router.push(profileHref);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save");
      setSaving(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-2xl px-4 py-8">
      <Link
        href={profileHref}
        className="text-muted-foreground hover:text-foreground mb-4 inline-flex items-center gap-1 text-sm"
      >
        <ArrowLeft className="h-4 w-4" />
        Back to profile
      </Link>

      <Card>
        <CardHeader>
          <CardTitle>Edit profile</CardTitle>
          <p className="text-muted-foreground text-sm">
            Your name, username, and avatar come from your Clerk account. Use
            the user menu in the header to change them.
          </p>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSave} className="space-y-5">
            <ReadOnlyField label="Name" value={me.name} />
            <ReadOnlyField label="Username" value={`@${me.username}`} />
            <ReadOnlyField label="Email" value={me.email} />

            <label className="block space-y-1.5">
              <div className="flex items-baseline justify-between">
                <span className="text-sm font-medium">Bio</span>
                <span className="text-muted-foreground text-xs tabular-nums">
                  {bio.length}/{MAX_BIO_LEN}
                </span>
              </div>
              <Textarea
                value={bio}
                onChange={(e) =>
                  setBio(e.target.value.slice(0, MAX_BIO_LEN))
                }
                placeholder="Tell people about yourself, your skills, history, and talents."
                rows={6}
                disabled={saving}
              />
            </label>

            {error && (
              <p
                role="alert"
                className="bg-destructive/10 text-destructive rounded-md px-3 py-2 text-sm"
              >
                {error}
              </p>
            )}

            <div className="flex justify-end gap-2 pt-1">
              <Button asChild variant="outline" disabled={saving}>
                <Link href={profileHref}>Cancel</Link>
              </Button>
              <Button type="submit" disabled={saving}>
                {saving && <Loader2 className="h-4 w-4 animate-spin" />}
                {saving ? "Saving…" : "Save changes"}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}

function ReadOnlyField({ label, value }: { label: string; value: string }) {
  return (
    <div className="space-y-1.5">
      <span className="text-sm font-medium">{label}</span>
      <div className="bg-muted text-muted-foreground flex h-9 items-center rounded-md px-3 text-sm">
        {value}
      </div>
    </div>
  );
}

function FormSkeleton() {
  return (
    <div className="mx-auto w-full max-w-2xl px-4 py-8">
      <Card>
        <CardHeader>
          <Skeleton className="h-6 w-40" />
          <Skeleton className="mt-2 h-4 w-72" />
        </CardHeader>
        <CardContent className="space-y-4">
          <Skeleton className="h-9 w-full" />
          <Skeleton className="h-9 w-full" />
          <Skeleton className="h-9 w-full" />
          <Skeleton className="h-32 w-full" />
        </CardContent>
      </Card>
    </div>
  );
}
