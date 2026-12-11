"use client";

import Link from "next/link";
import type { Resource } from "@/lib/archive";
import { authGateHref } from "@/lib/auth";
import styles from "./ResourceCard.module.css";

type ResourceCardProps = {
  resource: Resource;
  onOpen: (resource: Resource) => void;
};

export function ResourceCard({ resource, onOpen }: ResourceCardProps) {
  const gateNext = `/browse?q=${encodeURIComponent(resource.courseCode)}`;

  return (
    <article className={styles.card}>
      <p className={styles.meta}>
        <span className={styles.code}>{resource.courseCode}</span>
        <span className={styles.separator} aria-hidden="true">
          •
        </span>
        <span>{resource.term}</span>
        <span className={styles.separator} aria-hidden="true">
          •
        </span>
        <span>{resource.type}</span>
        <span className={styles.separator} aria-hidden="true">
          •
        </span>
        <span>{resource.format}</span>
        <span className={styles.separator} aria-hidden="true">
          •
        </span>
        <span>{resource.sizeMB.toFixed(1)} MB</span>
      </p>

      <h2 className={styles.title}>
        <button
          type="button"
          className={styles.titleButton}
          onClick={() => onOpen(resource)}
          aria-haspopup="dialog"
        >
          {resource.title}
        </button>
      </h2>

      <p className={styles.byline}>
        {resource.instructor}
        <span className={styles.bylineSeparator} aria-hidden="true">
          /
        </span>
        Uploaded by {resource.uploaderBatch}
        <span className={styles.bylineSeparator} aria-hidden="true">
          /
        </span>
        {resource.school}
      </p>

      <div className={styles.footer}>
        <span className={styles.campus}>{resource.campus}</span>
        <div className={styles.actions}>
          <Link
            className={styles.action}
            href={authGateHref("vote", gateNext)}
            aria-label={`Mark ${resource.title} as helpful. Verified NUST sign-in required.`}
          >
            Helpful ({resource.helpful})
          </Link>
          <Link
            className={styles.action}
            href={authGateHref("bookmark", gateNext)}
            aria-label={`Save ${resource.title} to bookmarks. Verified NUST sign-in required.`}
          >
            Bookmark
          </Link>
          <Link
            className={`${styles.action} ${styles.download}`}
            href={authGateHref("download", gateNext)}
            aria-label={`Download ${resource.title}. Verified NUST sign-in required.`}
          >
            Download
          </Link>
        </div>
      </div>
    </article>
  );
}
