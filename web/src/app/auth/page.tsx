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

      <div className={styles.imageSide}>
        <Image
          src={campusPhoto}
          alt="The NUST H-12 campus at sunset, with Jinnah Auditorium and the main office across the lawn."
          fill
          priority
          placeholder="blur"
          // The panel is hidden below 768px, so phones fetch only the
          // smallest variant instead of a full-width photo.
          sizes="(min-width: 768px) 50vw, 1px"
          className={styles.image}
        />
      </div>
    </div>
  );
}
