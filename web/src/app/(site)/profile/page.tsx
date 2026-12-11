import type { Metadata } from "next";
import { PageHeader } from "@/components/PageHeader";
import { ProfileForm } from "@/components/profile/ProfileForm";
import { ProfileTabs } from "@/components/profile/ProfileTabs";
import {
  bookmarkedSlugs,
  findResource,
  userUploads,
  type Resource,
} from "@/lib/archive";
import styles from "./profile.module.css";

export const metadata: Metadata = {
  title: "Your profile",
  description:
    "Manage your NUST academic details, saved bookmarks, and submitted course material.",
  robots: { index: false, follow: false },
};

const bookmarks = bookmarkedSlugs
  .map(findResource)
  .filter((resource): resource is Resource => Boolean(resource));

export default function ProfilePage() {
  return (
    <main id="main">
      <PageHeader
        width="medium"
        eyebrow="Profile"
        title="Your academic profile."
        lead="Keep your details current so uploads and bookmarks stay attached to the right batch."
      />

      <div className={`container ${styles.body}`}>
        <div className={styles.inner}>
          <ProfileForm />
          <ProfileTabs bookmarks={bookmarks} uploads={userUploads} />
        </div>
      </div>
    </main>
  );
}
