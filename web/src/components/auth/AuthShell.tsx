import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import campusPhoto from "@/assets/nust-h12-campus.webp";
import { Logo } from "@/components/Logo";
import styles from "./AuthShell.module.css";

/**
 * Sign-in style layout: the form card beside the H-12 campus photo with a
 * navy-to-blue shade and one line of text, like the dashboard banner.
 */
export function AuthShell({ title, lead, children }: { title: string; lead?: ReactNode; children: ReactNode }) {
  return (
    <div className={styles.page}>
      <div className={styles.card}>
        <Link className={styles.back} href="/">
          <Logo size={26} />
          <span>NustVerse</span>
        </Link>
        <div className={styles.intro}>
          <h1 className={styles.title}>{title}</h1>
          {lead ? <p className={styles.lead}>{lead}</p> : null}
        </div>
        {children}
      </div>
      <div className={styles.photo} aria-hidden="true">
        <Image src={campusPhoto} alt="" fill priority placeholder="blur" sizes="(min-width: 900px) 55vw, 100vw"
          className={styles.photoImage} />
        <span className={styles.shade} />
        <p className={styles.line}>Your courses, your batch, one place.</p>
      </div>
    </div>
  );
}
