"use client";

import Link from "next/link";
import {
  SignInButton,
  SignUpButton,
  SignedIn,
  SignedOut,
  UserButton,
} from "@clerk/nextjs";
import { BarChart3, ListChecks, Plus, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { NotificationsBell } from "@/components/notifications-bell";
import { useProStatus } from "@/lib/use-pro-status";

export function SiteHeader() {
  return (
    <header className="sticky top-0 z-30 border-b border-primary/20 bg-[#09090b]/80 backdrop-blur-md shadow-[0_4px_20px_rgba(13,204,242,0.05)]">
      <div className="mx-auto flex h-14 max-w-3xl items-center justify-between px-4">
        <Link href="/" className="flex items-center gap-2 font-bold text-lg tracking-tight text-white drop-shadow-[0_0_8px_rgba(255,255,255,0.3)]">
          <span className="inline-flex h-8 w-8 items-center justify-center rounded-md border-2 border-orange-500 text-orange-500 font-extrabold shadow-[0_0_15px_rgba(249,115,22,0.5),inset_0_0_10px_rgba(249,115,22,0.3)] drop-shadow-[0_0_8px_rgba(249,115,22,0.8)]">
            P
          </span>
          Product Hunt
        </Link>

        <div className="flex items-center gap-2">
          <SignedIn>
            <PlanLink />
            <Button asChild variant="ghost" size="sm" className="hidden sm:inline-flex text-[#00ff66] hover:text-[#00ff66] hover:bg-[#00ff66]/10 drop-shadow-[0_0_8px_rgba(0,255,102,0.8)]">
              <Link href="/launches">
                <ListChecks className="h-4 w-4 mr-1 text-[#00ff66]" />
                Launches
              </Link>
            </Button>
            <Button asChild variant="outline" size="sm" className="border-2 border-[#0dccf2] text-[#0dccf2] hover:text-[#0dccf2] bg-transparent hover:bg-[#0dccf2]/10 shadow-[0_0_15px_rgba(13,204,242,0.5),inset_0_0_10px_rgba(13,204,242,0.3)] drop-shadow-[0_0_8px_rgba(13,204,242,0.8)] hover:shadow-[0_0_20px_rgba(13,204,242,0.7),inset_0_0_15px_rgba(13,204,242,0.4)] transition-all rounded-md px-4">
              <Link href="/launch">
                <Plus className="h-4 w-4 mr-1 text-[#0dccf2]" />
                Launch
              </Link>
            </Button>
            <NotificationsBell />
            <UserButton afterSignOutUrl="/" />
          </SignedIn>
          <SignedOut>
            <Button asChild variant="ghost" size="sm" className="hidden sm:inline-flex">
              <Link href="/pricing">Pricing</Link>
            </Button>
            <SignInButton mode="modal">
              <Button variant="ghost" size="sm">
                Sign in
              </Button>
            </SignInButton>
            <SignUpButton mode="modal">
              <Button size="sm" className="bg-primary text-black hover:bg-primary/90 hover:shadow-[0_0_10px_rgba(13,204,242,0.4)] transition-all font-semibold">Sign up</Button>
            </SignUpButton>
          </SignedOut>
        </div>
      </div>
    </header>
  );
}

/**
 * For signed-in users:
 *   - Pro:    "Analytics" link to /analytics
 *   - Free:   "Upgrade" link to /pricing (gradient styling)
 *   - Loading the plan: render nothing to avoid a CTA flash.
 */
function PlanLink() {
  const { isPro, isLoading } = useProStatus();
  if (isLoading) return null;
  if (isPro) {
    return (
      <Button
        asChild
        variant="ghost"
        size="sm"
        className="hidden sm:inline-flex text-[#00ff66] hover:text-[#00ff66] hover:bg-[#00ff66]/10 drop-shadow-[0_0_8px_rgba(0,255,102,0.8)]"
      >
        <Link href="/analytics">
          <BarChart3 className="h-4 w-4 mr-1 text-[#00ff66]" />
          Analytics
        </Link>
      </Button>
    );
  }
  return (
    <Button
      asChild
      size="sm"
      className="hidden sm:inline-flex bg-gradient-to-r from-amber-400 to-orange-500 text-white hover:from-amber-500 hover:to-orange-600 border-0"
    >
      <Link href="/pricing">
        <Sparkles className="h-4 w-4" />
        Upgrade
      </Link>
    </Button>
  );
}
