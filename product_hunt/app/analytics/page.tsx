import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { auth } from "@clerk/nextjs/server";
import { SiteHeader } from "@/components/site-header";
import { AnalyticsDashboard } from "@/components/analytics-dashboard";

export const metadata: Metadata = {
  title: "Analytics — Product Hunt",
};

/**
 * Pro-only. Two layers of gate:
 *   1. proxy.ts middleware redirects unauthenticated users to sign-in.
 *   2. This page checks the Clerk plan claim server-side and bounces free
 *      users to /pricing. The Convex query also re-checks via requirePro,
 *      which is the actual security boundary — the page check is just UX.
 */
export default async function AnalyticsPage() {
  const { has } = await auth();
  if (!has({ plan: "pro" })) redirect("/pricing");

  return (
    <>
      <SiteHeader />
      <main className="mx-auto w-full max-w-4xl px-4 py-8">
        <AnalyticsDashboard />
      </main>
    </>
  );
}
