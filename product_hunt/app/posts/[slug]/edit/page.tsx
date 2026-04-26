import { preloadQuery, preloadedQueryResult } from "convex/nextjs";
import { notFound } from "next/navigation";
import { api } from "@/convex/_generated/api";
import { SiteHeader } from "@/components/site-header";
import { EditProductForm } from "@/components/edit-product-form";
import { getConvexAuthToken } from "@/lib/convex-auth";

export default async function EditProductPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const token = await getConvexAuthToken();

  // Fan-out two reads in parallel: the product itself and the viewer's user row.
  const [productPreloaded, viewerPreloaded] = await Promise.all([
    preloadQuery(api.products.getBySlug, { slug }, { token }),
    preloadQuery(api.users.current, {}, { token }),
  ]);

  const product = preloadedQueryResult(productPreloaded);
  const viewer = preloadedQueryResult(viewerPreloaded);

  // Server-side ownership gate. The mutation enforces this too — this is
  // belt-and-suspenders so non-makers don't even see the form.
  if (!product) notFound();
  if (!viewer || viewer._id !== product.maker?._id) notFound();

  return (
    <>
      <SiteHeader />
      <main>
        <EditProductForm preloaded={productPreloaded} />
      </main>
    </>
  );
}
