import { SiteHeader } from "@/components/site-header";
import { EditProfileForm } from "@/components/edit-profile-form";

export default function EditProfilePage() {
  return (
    <>
      <SiteHeader />
      <main>
        <EditProfileForm />
      </main>
    </>
  );
}
