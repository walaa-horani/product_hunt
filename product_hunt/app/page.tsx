import { Suspense } from "react";
import { SiteHeader } from "@/components/site-header";
import { Feed } from "@/components/feed";

export default function Home() {
  return (
    <>
      <SiteHeader />
      <main>
        <section className="border-b border-primary/20 bg-[#09090b] relative overflow-hidden">
          <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-primary/10 via-background to-background"></div>
          <div className="mx-auto max-w-3xl px-4 py-16 text-center relative z-10">
            <h1 className="text-4xl sm:text-5xl font-extrabold tracking-tight text-white drop-shadow-md">
              <span className="relative inline-block">
                <span className="relative z-10">The best new products,</span>
                <svg
                  className="absolute -bottom-2 left-0 w-full overflow-visible"
                  viewBox="0 0 200 10"
                  preserveAspectRatio="none"
                  style={{ height: "6px" }}
                >
                  <path
                    d="M 5,5 Q 100,0 195,8"
                    stroke="#0dccf2"
                    strokeWidth="4"
                    fill="none"
                    strokeLinecap="round"
                    className="drop-shadow-[0_0_8px_rgba(13,204,242,0.9)]"
                  />
                </svg>
              </span>{" "}
              every day.
            </h1>
            <p className="mt-4 text-lg text-primary/80 max-w-xl mx-auto">
              Discover and upvote the latest launches from makers around the world.
            </p>
          </div>
        </section>
        {/* Suspense boundary required because Feed → FeedFilters uses useSearchParams. */}
        <Suspense>
          <Feed />
        </Suspense>
      </main>
    </>
  );
}
