import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import campusPhoto from "@/assets/nust-h12-campus.webp";
import { AuthPanel } from "@/components/auth/AuthPanel";
import { isGateReason, safeNext } from "@/lib/auth";
import { Logo } from "@/components/Logo";
import styles from "./auth.module.css";

export const metadata: Metadata = {
  title: "Sign in",
  description:
    "Sign in with your official NUST email to download, bookmark, and upload course material.",
  robots: { index: false, follow: false },
};

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function readOne(value: string | string[] | undefined) {
  if (Array.isArray(value)) return value[0] ?? "";
  return value ?? "";
}

export default async function AuthPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const params = await searchParams;
  const reasonParam = readOne(params.reason);
  const reason = isGateReason(reasonParam) ? reasonParam : null;
  const requestedNext = readOne(params.next);
  const next = safeNext(requestedNext);

  return (
    <div className={styles.page}>
      <div className={styles.formSide}>
        <div className={styles.formInner}>
          <Link className={styles.back} href="/">
            <Logo size={26} />
            <span>
              <span className={styles.backArrow} aria-hidden="true">
                ←
              </span>{" "}
              NustVerse
            </span>
          </Link>

          <div className={`${styles.intro} reveal`}>
            <p className={styles.eyebrow}>Verified student access</p>
            <h1 className={styles.title}>Sign in to the archive.</h1>
            <p className={styles.lead}>
              Use your official NUST email to download reviewed files, save
              bookmarks, and submit material for the next batch.
            </p>
          </div>

          <div className={`${styles.card} reveal`} style={{ ["--i" as string]: 1 }}>
            <AuthPanel reason={reason} next={next} />
          </div>
        </div>
      </div>

      <aside className={styles.imageSide} aria-label="About verified access">
        <Image
          src={campusPhoto}
          alt="The NUST H-12 campus at sunset, with Jinnah Auditorium and the main office across the lawn."
          fill
          priority
          placeholder="blur"
          // The panel is hidden below 768px, so phones fetch only the
          // smallest variant instead of a full-width photo.
          sizes="(min-width: 768px) 45vw, 1px"
          className={styles.image}
        />
        <div className={styles.overlay} aria-hidden="true" />
        <div className={`${styles.imageContent} stagger`}>
          <p className={styles.imageEyebrow}>NUST course archive</p>
          <h2 className={styles.imageTitle}>
            Course files from your own campus, tied to your batch.
          </h2>
          <p className={styles.imageLead}>
            Sign in with an official NUST address to access material that has
            already passed malware and duplicate checks.
          </p>
          <ul className={styles.imageList}>
            <li>Official NUST email domains only</li>
            <li>Moderator review before publication</li>
            <li>Bookmarks and uploads attached to your profile</li>
          </ul>
        </div>
      </aside>
    </div>
  );
}
