"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { Resource } from "@/lib/archive";
import { formatDate } from "@/lib/archive";
import { authGateHref } from "@/lib/auth";
import { Badge } from "@/components/ui/Badge";
import formStyles from "@/components/ui/form.module.css";
import styles from "./ResourceDetailDrawer.module.css";

type ResourceDetailDrawerProps = {
  resource: Resource;
  onClose: () => void;
};

export function ResourceDetailDrawer({
  resource,
  onClose,
}: ResourceDetailDrawerProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [reported, setReported] = useState(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    dialog.showModal();
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    return () => {
      document.body.style.overflow = previousOverflow;
      if (dialog.open) dialog.close();
    };
  }, []);

  const gateNext = `/browse?q=${encodeURIComponent(resource.courseCode)}`;

  return (
    <dialog
      ref={dialogRef}
      className={styles.dialog}
      aria-labelledby="resource-drawer-title"
      onClose={onClose}
      onCancel={(event) => {
        event.preventDefault();
        dialogRef.current?.close();
      }}
    >
      <div className={styles.panel}>
        <div className={styles.top}>
          <p className={styles.eyebrow}>
            {resource.courseCode} / {resource.term} / {resource.type}
          </p>
          <button
            type="button"
            className={styles.close}
            onClick={() => dialogRef.current?.close()}
            aria-label="Close resource details"
          >
            <span aria-hidden="true">×</span>
          </button>
        </div>

        <div className={styles.scroll}>
          <div>
            <h2 id="resource-drawer-title" className={styles.title}>
              {resource.title}
            </h2>
            <p className={styles.course}>
              {resource.courseTitle} / {resource.school} / {resource.campus}
            </p>
          </div>

          <dl className={styles.meta}>
            <div>
              <dt>Instructor</dt>
              <dd>{resource.instructor}</dd>
            </div>
            <div>
              <dt>Uploaded by</dt>
              <dd>{resource.uploaderBatch}</dd>
            </div>
            <div>
              <dt>Last revised</dt>
              <dd>{formatDate(resource.revisionDate)}</dd>
            </div>
            <div>
              <dt>File</dt>
              <dd>
                {resource.format}, {resource.sizeMB.toFixed(1)} MB
              </dd>
            </div>
          </dl>

          <section className={styles.section} aria-labelledby="drawer-about">
            <h3 id="drawer-about">About this file</h3>
            <p>{resource.description}</p>
          </section>

          <section className={styles.verify} aria-labelledby="drawer-verify">
            <div className={styles.verifyHead}>
              <h3 id="drawer-verify">Verification</h3>
              <Badge tone={resource.scanStatus === "PASSED" ? "success" : "warning"}>
                Scan {resource.scanStatus.toLowerCase()}
              </Badge>
            </div>
            <p>
              Checked for malware, file signatures, and duplicate uploads before
              publication.
            </p>
            <dl className={styles.hash}>
              <dt>SHA-256</dt>
              <dd>{resource.sha256}</dd>
            </dl>
          </section>

          <section className={styles.downloadBlock} aria-labelledby="drawer-download">
            <div>
              <h3 id="drawer-download">Download</h3>
              <p>
                Downloads are limited to verified NUST students. Sign in with
                your official NUST email to request a signed link.
              </p>
            </div>
            <Link
              className={`${formStyles.button} ${formStyles.primary}`}
              href={authGateHref("download", gateNext)}
            >
              Sign in to download
            </Link>
          </section>

          <details className={styles.report}>
            <summary>Report an issue</summary>
            {reported ? (
              <p className={styles.reportDone} role="status">
                Report received. A moderator will review this resource.
              </p>
            ) : (
              <form
                className={styles.reportForm}
                onSubmit={(event) => {
                  event.preventDefault();
                  setReported(true);
                }}
              >
                <label className={styles.reportLabel} htmlFor="report-note">
                  What is wrong with this file?
                </label>
                <textarea
                  id="report-note"
                  name="report-note"
                  className={formStyles.textarea}
                  placeholder="Wrong course, missing pages, copyright concern..."
                  required
                />
                <button
                  className={`${formStyles.button} ${formStyles.secondary}`}
                  type="submit"
                >
                  Send report
                </button>
              </form>
            )}
          </details>
        </div>
      </div>
    </dialog>
  );
}
