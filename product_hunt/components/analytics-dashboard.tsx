"use client";

import Link from "next/link";
import { useQuery } from "convex/react";
import { BarChart3, Eye, MousePointerClick, MessageSquare, ThumbsUp, TrendingUp } from "lucide-react";
import { api } from "@/convex/_generated/api";
import { Skeleton } from "@/components/ui/skeleton";

const COLORS = {
  views: "#0dccf2",   // Cyan
  clicks: "#f97316",  // Orange
  ctr: "#00ff66",     // Green
  upvotes: "#d946ef", // Magenta
  comments: "#0dccf2", // Cyan
};

export function AnalyticsDashboard() {
  const data = useQuery(api.analytics.myAnalytics);

  if (data === undefined) {
    return (
      <div className="space-y-3">
        {Array.from({ length: 3 }).map((_, i) => (
          <Skeleton key={i} className="h-24 w-full bg-[#121214]/50" />
        ))}
      </div>
    );
  }

  if (data.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-[#0dccf2]/30 bg-[#121214]/50 backdrop-blur-sm px-6 py-16 text-center shadow-[0_0_20px_rgba(13,204,242,0.05)]">
        <BarChart3 className="mx-auto mb-3 h-8 w-8 text-[#0dccf2] drop-shadow-[0_0_8px_rgba(13,204,242,0.5)]" />
        <p className="text-lg font-bold text-white tracking-tight">No launches to measure</p>
        <p className="mt-2 text-sm text-muted-foreground max-w-sm mx-auto">
          Once you publish a product, its views, clicks, and CTR will show up
          here.
        </p>
      </div>
    );
  }

  // Aggregate roll-up shown above the per-product table.
  const totals = data.reduce(
    (acc, r) => ({
      views: acc.views + r.viewCount,
      clicks: acc.clicks + r.clickCount,
      upvotes: acc.upvotes + r.upvoteCount,
      comments: acc.comments + r.commentCount,
    }),
    { views: 0, clicks: 0, upvotes: 0, comments: 0 },
  );
  const totalCtr = totals.views > 0 ? totals.clicks / totals.views : null;

  return (
    <div className="space-y-8 relative px-4 py-8">
      {/* Subtle circuit/tech background could go here. We'll use a subtle radial glow + dark bg to match the vibe */}
      <div className="fixed inset-0 -z-10 bg-[#09090b] flex justify-center items-center overflow-hidden">
        <div className="absolute top-[20%] w-[800px] h-[400px] bg-[#0dccf2]/5 blur-[120px] rounded-[100%] pointer-events-none" />
      </div>
      
      <h1 
        className="text-3xl font-bold tracking-tight mb-6"
        style={{ color: COLORS.views, textShadow: `0 0 10px ${COLORS.views}80` }}
      >
        Analytics
      </h1>

      <section className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        <Stat 
          label="Total views" 
          value={totals.views.toLocaleString()} 
          colorHex={COLORS.views} 
          icon={<TrendingUp className="h-4 w-4" />}
        />
        <Stat 
          label="Clicks" 
          value={totals.clicks.toLocaleString()} 
          colorHex={COLORS.clicks} 
        />
        <Stat
          label="Overall CTR"
          value={totalCtr === null ? "—" : formatPct(totalCtr)}
          colorHex={COLORS.ctr}
        />
        <Stat 
          label="Total upvotes" 
          value={totals.upvotes.toLocaleString()} 
          colorHex={COLORS.upvotes} 
        />
      </section>

      <section>
        <h2 className="mb-4 text-xl font-bold tracking-tight text-white drop-shadow-[0_0_8px_rgba(255,255,255,0.2)]">By launch</h2>
        <div 
          className="overflow-x-auto rounded-xl border bg-[#09090b]/80 border-white/10 shadow-[0_4px_20px_rgba(0,0,0,0.5)] backdrop-blur-md text-white"
        >
          <table className="w-full text-sm whitespace-nowrap">
            <thead className="border-b border-white/10 text-xs uppercase tracking-wider text-muted-foreground bg-white/5">
              <tr>
                <th scope="col" className="px-6 py-4 text-left font-medium">Product</th>
                <th scope="col" className="px-6 py-4 text-left font-medium">Views</th>
                <th scope="col" className="px-6 py-4 text-left font-medium">Clicks</th>
                <th scope="col" className="px-6 py-4 text-left font-medium">CTR</th>
                <th scope="col" className="px-6 py-4 text-left font-medium">Upvotes</th>
                <th scope="col" className="px-6 py-4 text-left font-medium">Comments</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {data.map((row) => (
                <tr key={row._id} className="hover:bg-white/5 transition-colors">
                  <td className="px-6 py-4">
                    <Link
                      href={`/posts/${row.slug}`}
                      className="font-bold text-white hover:text-[#0dccf2] transition-colors drop-shadow-[0_0_2px_rgba(255,255,255,0.5)]"
                    >
                      {row.name}
                    </Link>
                  </td>
                  <td className="px-6 py-4 tabular-nums">
                    <span 
                      className="inline-flex items-center gap-2 font-medium"
                      style={{ color: COLORS.views, textShadow: `0 0 8px ${COLORS.views}60` }}
                    >
                      <Eye className="h-4 w-4" />
                      {row.viewCount.toLocaleString()}
                    </span>
                  </td>
                  <td className="px-6 py-4 tabular-nums">
                    <span 
                      className="inline-flex items-center gap-2 font-medium"
                      style={{ color: COLORS.clicks, textShadow: `0 0 8px ${COLORS.clicks}60` }}
                    >
                      <MousePointerClick className="h-4 w-4" />
                      {row.clickCount.toLocaleString()}
                    </span>
                  </td>
                  <td className="px-6 py-4 tabular-nums font-bold">
                    <span
                      style={{ color: COLORS.ctr, textShadow: `0 0 8px ${COLORS.ctr}60` }}
                    >
                      {row.ctr === null ? "—" : formatPct(row.ctr)}
                    </span>
                  </td>
                  <td className="px-6 py-4 tabular-nums">
                    <span 
                      className="inline-flex items-center gap-2 font-medium"
                      style={{ color: COLORS.upvotes, textShadow: `0 0 8px ${COLORS.upvotes}60` }}
                    >
                      <ThumbsUp className="h-4 w-4" />
                      {row.upvoteCount.toLocaleString()}
                    </span>
                  </td>
                  <td className="px-6 py-4 tabular-nums">
                    <span 
                      className="inline-flex items-center gap-2 font-medium"
                      style={{ color: COLORS.comments, textShadow: `0 0 8px ${COLORS.comments}60` }}
                    >
                      <MessageSquare className="h-4 w-4" />
                      {row.commentCount.toLocaleString()}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

function Stat({ label, value, colorHex, icon }: { label: string; value: string; colorHex: string; icon?: React.ReactNode }) {
  return (
    <div 
      className="relative overflow-hidden rounded-xl border bg-[#09090b]/80 p-5 transition-all duration-300 backdrop-blur-md"
      style={{ 
        borderColor: colorHex, 
        boxShadow: `0 0 15px ${colorHex}40, inset 0 0 10px ${colorHex}20` 
      }}
    >
      <div className="flex justify-between items-start">
        <div className="text-xs uppercase tracking-wider text-muted-foreground font-medium">
          {label}
        </div>
        {icon && (
          <div style={{ color: colorHex, textShadow: `0 0 8px ${colorHex}80` }}>
            {icon}
          </div>
        )}
      </div>
      <div 
        className="mt-3 text-3xl font-bold tabular-nums tracking-tight"
        style={{ color: colorHex, textShadow: `0 0 12px ${colorHex}60` }}
      >
        {value}
      </div>
      {icon && (
        <div className="absolute -bottom-2 -right-2 opacity-20">
          <TrendingUp className="h-20 w-20" style={{ color: colorHex }} />
        </div>
      )}
    </div>
  );
}

function formatPct(n: number): string {
  return `${(n * 100).toFixed(1)}%`;
}
