"use client";

import { useEffect, useRef, useState } from "react";
import { useQuery } from "convex/react";
import { Loader2, X } from "lucide-react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Input } from "@/components/ui/input";

export type CoMaker = {
  _id: Id<"users">;
  name: string;
  username: string;
  imageUrl?: string;
};

const SEARCH_DEBOUNCE_MS = 200;
const DEFAULT_MAX = 4;

export function CoMakerPicker({
  value,
  onChange,
  disabled,
  max = DEFAULT_MAX,
}: {
  value: CoMaker[];
  onChange: (next: CoMaker[]) => void;
  disabled?: boolean;
  max?: number;
}) {
  const [input, setInput] = useState("");
  const [debounced, setDebounced] = useState("");
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const t = setTimeout(() => setDebounced(input.trim()), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(t);
  }, [input]);

  // Close the dropdown on outside click. Keeps focus behavior simple.
  useEffect(() => {
    function onDown(e: MouseEvent) {
      if (!containerRef.current?.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, []);

  const atMax = value.length >= max;
  const selectedIds = new Set(value.map((u) => u._id));
  const shouldSearch = !atMax && !disabled && debounced.length > 0;

  const results = useQuery(
    api.users.search,
    shouldSearch ? { query: debounced } : "skip",
  );
  const filtered = results?.filter((r) => !selectedIds.has(r._id)) ?? [];
  const showDropdown = open && shouldSearch;

  function add(user: CoMaker) {
    if (selectedIds.has(user._id) || value.length >= max) return;
    onChange([...value, user]);
    setInput("");
    setDebounced("");
  }

  function remove(id: Id<"users">) {
    onChange(value.filter((u) => u._id !== id));
  }

  return (
    <div ref={containerRef} className="relative space-y-2">
      {value.length > 0 && (
        <ul className="flex flex-wrap gap-2">
          {value.map((u) => (
            <li
              key={u._id}
              className="bg-accent text-accent-foreground flex items-center gap-1.5 rounded-full pl-1 pr-2 py-1 text-sm"
            >
              {u.imageUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={u.imageUrl}
                  alt=""
                  className="h-5 w-5 rounded-full object-cover"
                />
              ) : (
                <div className="bg-muted h-5 w-5 rounded-full" />
              )}
              <span className="font-medium">{u.name}</span>
              <span className="text-muted-foreground">@{u.username}</span>
              <button
                type="button"
                onClick={() => remove(u._id)}
                disabled={disabled}
                aria-label={`Remove ${u.username}`}
                className="hover:bg-background ml-0.5 rounded-full p-0.5"
              >
                <X className="h-3 w-3" />
              </button>
            </li>
          ))}
        </ul>
      )}

      {!atMax && (
        <Input
          value={input}
          onChange={(e) => {
            setInput(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          disabled={disabled}
          placeholder="Search by username…"
          autoComplete="off"
        />
      )}

      {showDropdown && (
        <div className="bg-popover absolute z-10 mt-1 max-h-72 w-full overflow-auto rounded-md border shadow-md">
          {results === undefined ? (
            <div className="text-muted-foreground flex items-center gap-2 px-3 py-2 text-sm">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              Searching…
            </div>
          ) : filtered.length === 0 ? (
            <div className="text-muted-foreground px-3 py-2 text-sm">
              No matches for &ldquo;{debounced}&rdquo;
            </div>
          ) : (
            <ul>
              {filtered.map((u) => (
                <li key={u._id}>
                  <button
                    type="button"
                    onClick={() => add(u)}
                    className="hover:bg-accent flex w-full items-center gap-2 px-3 py-2 text-left text-sm"
                  >
                    {u.imageUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={u.imageUrl}
                        alt=""
                        className="h-7 w-7 rounded-full object-cover"
                      />
                    ) : (
                      <div className="bg-muted h-7 w-7 rounded-full" />
                    )}
                    <div className="min-w-0">
                      <div className="truncate font-medium">{u.name}</div>
                      <div className="text-muted-foreground truncate text-xs">
                        @{u.username}
                      </div>
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {atMax && (
        <p className="text-muted-foreground text-xs">
          Max {max} co-makers. Remove one to add another.
        </p>
      )}
    </div>
  );
}
