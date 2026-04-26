"use client";

import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Search, X } from "lucide-react";
import { CATEGORIES } from "@/lib/categories";
import { Input } from "@/components/ui/input";

const SEARCH_DEBOUNCE_MS = 250;

export function FeedFilters() {
  const router = useRouter();
  const params = useSearchParams();
  const urlQuery = params.get("q") ?? "";
  const urlCategory = params.get("category") ?? "";

  // Local state lets the input feel snappy; we push to the URL after debounce.
  const [text, setText] = useState(urlQuery);
  // Re-sync local state when the URL changes from elsewhere (back button,
  // Clear, programmatic nav). React docs pattern for "adjusting state on
  // prop change" without a useEffect: compare against a tracked previous
  // value during render.
  const [prevUrlQuery, setPrevUrlQuery] = useState(urlQuery);
  if (urlQuery !== prevUrlQuery) {
    setPrevUrlQuery(urlQuery);
    setText(urlQuery);
  }

  useEffect(() => {
    const t = setTimeout(() => {
      if (text === urlQuery) return;
      pushParams(router, params, { q: text });
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(t);
  }, [text, urlQuery, router, params]);

  const isActive = urlQuery.length > 0 || urlCategory.length > 0;

  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
      <div className="relative flex-1">
        <Search className="text-muted-foreground pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2" />
        <Input
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Search products by name…"
          className="pl-8 border-2 border-[#0dccf2] bg-[#121214]/80 text-white placeholder:text-muted-foreground focus-visible:ring-[#0dccf2] focus-visible:ring-offset-0 shadow-[0_0_15px_rgba(13,204,242,0.4)] rounded-xl transition-all"
          aria-label="Search products"
        />
      </div>

      <select
        value={urlCategory}
        onChange={(e) =>
          pushParams(router, params, { category: e.target.value })
        }
        aria-label="Filter by category"
        className="border-2 border-[#121214] hover:border-[#0dccf2] bg-[#121214]/80 text-white focus-visible:border-[#0dccf2] focus-visible:ring-[#0dccf2] h-9 rounded-xl px-3 text-sm outline-none focus-visible:ring-[1px] sm:w-48 shadow-[0_0_15px_rgba(13,204,242,0.1)] hover:shadow-[0_0_15px_rgba(13,204,242,0.4)] transition-all"
      >
        <option value="">All categories</option>
        {CATEGORIES.map((c) => (
          <option key={c} value={c}>
            {c}
          </option>
        ))}
      </select>

      {isActive && (
        <button
          type="button"
          onClick={() => router.replace("/")}
          className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1 text-sm"
        >
          <X className="h-3.5 w-3.5" />
          Clear
        </button>
      )}
    </div>
  );
}

function pushParams(
  router: ReturnType<typeof useRouter>,
  current: ReturnType<typeof useSearchParams>,
  updates: Record<string, string>,
) {
  const next = new URLSearchParams(current.toString());
  for (const [key, value] of Object.entries(updates)) {
    if (value) next.set(key, value);
    else next.delete(key);
  }
  const qs = next.toString();
  // replace (not push) so the browser-back button doesn't have to walk
  // through every keystroke of a search.
  router.replace(qs ? `/?${qs}` : "/");
}
