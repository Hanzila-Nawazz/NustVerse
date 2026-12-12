import type { Metadata } from "next";
import { PageHeader } from "@/components/PageHeader";
import { MicrosoftCallback } from "@/components/auth/MicrosoftCallback";
import styles from "../../(site)/profile/profile.module.css";

export const metadata: Metadata = {
  title: "Microsoft sign-in",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default function MicrosoftCallbackPage() {
  return (
    <>
      <PageHeader width="narrow" eyebrow="Verified student access" title="Microsoft sign-in" />
      <div className={`container ${styles.body}`}>
        <div className={styles.inner}><MicrosoftCallback /></div>
      </div>
    </>
  );
}
