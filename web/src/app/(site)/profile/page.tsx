import type { Metadata } from "next";
import { ProfileForm } from "@/components/profile/ProfileForm";
import { PageTitle, cardStyles } from "@/components/ui/Card";
import { Protected } from "@/lib/session";
import { safeNext } from "@/lib/auth";

export const metadata: Metadata = {
  title: "Your profile",
  description:
    "Manage your NUST academic details, saved bookmarks, and submitted course material.",
  robots: { index: false, follow: false },
};

export default async function ProfilePage({ searchParams }: {
  searchParams: Promise<{ next?: string | string[]; tab?: string }>;
}) {
  const { next, tab } = await searchParams;
  const destination = safeNext(typeof next === "string" ? next : undefined, "");
  return (
    <div className={`${cardStyles.page} ${cardStyles.wide}`}>
      <PageTitle title="Your profile"
        lead="Your photo, name and academic details. They appear on your uploads and public profile." />
      <Protected next={destination ? `/profile?next=${encodeURIComponent(destination)}` : "/profile"}>
        <ProfileForm key={tab} next={destination} tab={tab} />
      </Protected>
    </div>
  );
}
