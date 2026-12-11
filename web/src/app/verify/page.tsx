import type { Metadata } from "next";
import { PageHeader } from "@/components/PageHeader";
import { VerifyPanel } from "@/components/auth/VerifyPanel";
import styles from "../(site)/profile/profile.module.css";

export const metadata: Metadata = {
  title: "Verify your email",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default function VerifyPage() {
  return (
    <main id="main">
      <PageHeader width="narrow" eyebrow="Verified student access" title="Verify your NUST email." />
      <div className={`container ${styles.body}`}>
        <div className={styles.inner}><VerifyPanel /></div>
      </div>
    </main>
  );
}
