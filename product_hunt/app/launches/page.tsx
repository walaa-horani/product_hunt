import { SiteHeader } from "@/components/site-header";
import { LaunchesPage } from "@/components/launches-page";

export default function MyLaunchesPage() {
  return (
    <>
      <SiteHeader />
      <main>
        <LaunchesPage />
      </main>
    </>
  );
}
