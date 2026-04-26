"use client";

import { PricingTable, SignedIn, SignedOut, SignInButton } from "@clerk/nextjs";
import { Button } from "@/components/ui/button";

/**
 * Wraps Clerk's hosted PricingTable. Signed-out viewers see a Sign In CTA
 * because the PricingTable's checkout flow requires an authenticated user
 * — without auth, clicking "Subscribe" inside the table would dead-end.
 */
export function PricingPageClient() {
  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-12">
      <header className="mb-8 text-center">
        <h1 className="text-3xl font-bold tracking-tight">
          Become a Super User
        </h1>
        <p className="text-muted-foreground mt-2">
          Pin your launches, stand out with a Pro badge, and unlock launch
          analytics.
        </p>
      </header>

      <SignedOut>
        <div className="rounded-xl border border-dashed border-border bg-card p-8 text-center">
          <p className="text-sm text-muted-foreground mb-4">
            Sign in first to subscribe. We&apos;ll bring you back here.
          </p>
          <SignInButton mode="modal">
            <Button>Sign in</Button>
          </SignInButton>
        </div>
      </SignedOut>

      <SignedIn>
        <PricingTable />
      </SignedIn>
    </div>
  );
}
