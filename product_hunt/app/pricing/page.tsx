import type { Metadata } from "next";
import { PricingPageClient } from "@/components/pricing-page-client";
import { SiteHeader } from "@/components/site-header";

export const metadata: Metadata = {
  title: "Pricing — Product Hunt",
};

export default function PricingPage() {
  return (
    <>
      <SiteHeader />
      <main>
        <PricingPageClient />
      </main>
    </>
  );
}
