import type { Metadata } from "next";
import Link from "next/link";
import { AuthPanel } from "@/components/auth/AuthPanel";
import { isGateReason, safeNext } from "@/lib/auth";
import { Logo } from "@/components/Logo";
import { HeroScene } from "@/components/landing/HeroScene";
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
        <div className={`${styles.formInner} reveal`}>
          <Link className={styles.back} href="/">
            <Logo size={26} />
            <span>NustVerse</span>
          </Link>

          <div className={styles.intro}>
            <h1 className={styles.title}>Sign in</h1>
            <p className={styles.lead}>
              Use your official NUST email to download, bookmark and share course files.
            </p>
          </div>

          <AuthPanel reason={reason} next={next} />
        </div>
      </div>

      <div className={styles.artSide}>
        <div className={styles.artInner}>
          <p className={styles.artTitle}>Your courses, your batch, one place.</p>
          <p className={styles.artLead}>Follow courses, save files and track your uploads from your dashboard.</p>
          <HeroScene />
        </div>
      </div>
    </div>
  );
}
