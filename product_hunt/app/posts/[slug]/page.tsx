import { preloadQuery, preloadedQueryResult } from "convex/nextjs";
import { notFound } from "next/navigation";
import { api } from "@/convex/_generated/api";
import { SiteHeader } from "@/components/site-header";
import { ProductDetail } from "@/components/product-detail";
import { getConvexAuthToken } from "@/lib/convex-auth";

export default async function PostPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const token = await getConvexAuthToken();
  const preloaded = await preloadQuery(
    api.products.getBySlug,
    { slug },
    { token },
  );
  if (!preloadedQueryResult(preloaded)) notFound();

  return (
    <>
      <SiteHeader />
      <main>
        <ProductDetail preloaded={preloaded} />
      </main>
    </>
  );
}
