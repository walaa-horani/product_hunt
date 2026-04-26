import { preloadQuery, preloadedQueryResult } from "convex/nextjs";
import { notFound } from "next/navigation";
import { api } from "@/convex/_generated/api";
import { SiteHeader } from "@/components/site-header";
import { ProfilePage } from "@/components/profile-page";
import { getConvexAuthToken } from "@/lib/convex-auth";

export default async function UserPage({
  params,
}: {
  params: Promise<{ username: string }>;
}) {
  const { username } = await params;
  const token = await getConvexAuthToken();
  const preloaded = await preloadQuery(
    api.users.getByUsername,
    { username },
    { token },
  );
  if (!preloadedQueryResult(preloaded)) notFound();

  return (
    <>
      <SiteHeader />
      <main>
        <ProfilePage preloaded={preloaded} />
      </main>
    </>
  );
}
