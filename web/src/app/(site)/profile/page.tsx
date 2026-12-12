import type { Metadata } from "next";
import { PageHeader } from "@/components/PageHeader";
import { ProfileForm } from "@/components/profile/ProfileForm";
import { Protected } from "@/lib/session";
import { safeNext } from "@/lib/auth";
import styles from "./profile.module.css";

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
    <>
      <PageHeader
        width="medium"
        eyebrow="Profile"
        title="Your academic profile."
        lead="Keep your details current so uploads and bookmarks stay attached to the right batch."
      />

      <div className={`container ${styles.body}`}>
        <div className={styles.inner}>
          <Protected next={destination ? `/profile?next=${encodeURIComponent(destination)}` : "/profile"}>
            <ProfileForm key={tab} next={destination} tab={tab} />
          </Protected>
        </div>
      </div>
    </>
  );
}
