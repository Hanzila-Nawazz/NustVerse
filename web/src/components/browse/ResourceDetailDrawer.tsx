"use client";

import { useEffect, useRef, useState } from "react";
import { api, errorMessage } from "@/lib/api";
import type { ReportCategory, ResourceDetail } from "@/lib/api-types";
import { formatDate, termLabel } from "@/lib/archive";
import { validateMaterialUrl } from "@/lib/validation";
import { Badge } from "@/components/ui/Badge";
import formStyles from "@/components/ui/form.module.css";
import styles from "./ResourceDetailDrawer.module.css";
import { formatBytes } from "@/lib/validation";

const categories: { id: ReportCategory; label: string }[] = [
  { id: "wrong_course", label: "Wrong course" },
  { id: "duplicate", label: "Duplicate" },
  { id: "broken_file_or_link", label: "Broken file or link" },
  { id: "copyright", label: "Copyright concern" },
  { id: "inappropriate", label: "Inappropriate content" },
  { id: "other", label: "Other" },
];

export function ResourceDetailDrawer({ id, campus, focusDownload, onClose, onHidden }: {
  id: string;
  campus?: string;
  focusDownload?: boolean;
  onClose: () => void;
  onHidden?: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const downloadHeadingRef = useRef<HTMLHeadingElement>(null);
  const [resource, setResource] = useState<ResourceDetail>();
  const [loadError, setLoadError] = useState("");
  const [downloadError, setDownloadError] = useState("");
  const [reportError, setReportError] = useState("");
  const [downloading, setDownloading] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [reported, setReported] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [downloaded, setDownloaded] = useState(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const trigger = document.activeElement;
    dialog.showModal();
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previousOverflow;
      if (dialog.open) dialog.close();
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus();
      else document.getElementById("main")?.focus();
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    api.detail(id, controller.signal).then(setResource).catch((error) => {
      if (!controller.signal.aborted) setLoadError(errorMessage(error));
    });
    return () => controller.abort();
  }, [id]);

  useEffect(() => {
    if (resource && focusDownload && document.activeElement === closeRef.current) {
      downloadHeadingRef.current?.focus();
    }
  }, [resource, focusDownload]);

  async function download(file: string) {
    setDownloading(true);
    setDownloaded(false);
    setDownloadError("");
    try {
      const { url } = await api.download(id, file);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.referrerPolicy = "no-referrer";
      document.body.append(anchor);
      anchor.click();
      anchor.remove();
      setDownloaded(true);
    } catch (error) {
      setDownloadError(errorMessage(error));
    } finally {
      setDownloading(false);
    }
  }

  async function report(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const category = form.get("category") as ReportCategory;
    const note = String(form.get("report-note") ?? "").trim();
    if (!categories.some((item) => item.id === category) || (category === "other" && !note) || note.length > 10000) {
      setReportError("Choose a reason and include details if you select Other.");
      return;
    }
    setReporting(true);
    setReportError("");
    try {
      const result = await api.report(id, category, note);
      setReported(result.reported);
      setHidden(result.auto_hidden);
      if (result.auto_hidden) onHidden?.();
    } catch (error) {
      setReportError(errorMessage(error));
    } finally {
      setReporting(false);
    }
  }

  const link = resource?.link_url;
  const safeLink = link && !validateMaterialUrl(link) ? link : null;

  return (
    <dialog ref={dialogRef} className={styles.dialog} aria-labelledby="resource-drawer-title"
      onCancel={(event) => { event.preventDefault(); onClose(); }}>
      <div className={styles.panel}>
        <div className={styles.top}>
          <p className={styles.eyebrow}>
            {resource ? `${resource.course_code} / ${termLabel(resource.term_season, resource.term_year)} / ${resource.resource_type_name}` : "Archive"}
          </p>
          <button ref={closeRef} type="button" className={styles.close} onClick={onClose} aria-label="Close resource details">
            <span aria-hidden="true">×</span>
          </button>
        </div>
        <div className={styles.scroll}>
          <div>
            <h2 id="resource-drawer-title" className={styles.title}>{resource?.title ?? "Resource details"}</h2>
            {resource ? <p className={styles.course}>
              {[resource.course_title, resource.school_abbreviation, campus].filter(Boolean).join(" / ")}
            </p> : null}
          </div>
          {!resource ? <p className={loadError ? formStyles.error : formStyles.feedback} role={loadError ? "alert" : "status"}>
            {loadError || "Loading resource…"}
          </p> : (
            <>
              <dl className={styles.meta}>
                <div><dt>Instructor</dt><dd>{resource.instructor_name ?? "Unknown instructor"}</dd></div>
                <div><dt>Uploaded by</dt><dd>{resource.uploader_year_tag ?? resource.uploader_name}</dd></div>
                <div><dt>Last revised</dt><dd>{formatDate(resource.updated_at)}</dd></div>
                <div><dt>File</dt><dd>{resource.content_kind === "link" ? "External link" : resource.files.map(
                  (file) => `${file.detected_format?.toUpperCase() ?? file.original_name}, ${formatBytes(file.byte_size)}`,
                ).join(" / ")}</dd></div>
              </dl>
              {resource.description || resource.tags.length ? (
                <section className={styles.section} aria-labelledby="drawer-about">
                  <h3 id="drawer-about">About this file</h3>
                  {resource.description ? <p>{resource.description}</p> : null}
                  {resource.tags.length ? <p>{resource.tags.map((tag) => tag.name).join(" · ")}</p> : null}
                </section>
              ) : null}
              {resource.files.length ? (
                <section className={styles.verify} aria-labelledby="drawer-verify">
                  <div className={styles.verifyHead}>
                    <h3 id="drawer-verify">Verification</h3>
                    {resource.files.every((file) => file.check_status === "passed") ? <Badge tone="success">Scan passed</Badge> : null}
                  </div>
                  <p>Checked for malware, file signatures, and duplicate uploads before publication.</p>
                  {resource.files.map((file) => file.sha256 ? (
                    <dl className={styles.hash} key={file.id}>
                      <dt>{resource.files.length > 1 ? `SHA-256 · ${file.original_name}` : "SHA-256"}</dt>
                      <dd>{file.sha256}</dd>
                    </dl>
                  ) : null)}
                </section>
              ) : null}
              <section className={styles.downloadBlock} aria-labelledby="drawer-download">
                <div>
                  <h3 ref={downloadHeadingRef} id="drawer-download" tabIndex={-1}>Download</h3>
                  <p>{hidden ? "This resource has been hidden for review." : "Downloads are limited to verified NUST students."}</p>
                  {downloadError ? <p className={formStyles.error} role="alert">{downloadError}</p> : null}
                  {downloaded ? <p role="status">Download requested.</p> : null}
                </div>
                {!hidden && safeLink ? <a className={`${formStyles.button} ${formStyles.primary}`}
                  href={safeLink} target="_blank" rel="noopener noreferrer">Open material link</a> : null}
                {!hidden && resource.files.length ? <div className={formStyles.actions}>
                  {resource.files.map((file) => (
                    <button key={file.id} className={`${formStyles.button} ${formStyles.primary}`} type="button"
                      disabled={downloading} onClick={() => void download(file.id)}>
                      {resource.files.length === 1 ? "Download file" : file.original_name}
                    </button>
                  ))}
                </div> : null}
              </section>
              <details className={styles.report} open={reported || undefined}>
                <summary>Report an issue</summary>
                {reported || resource.has_reported ? (
                  <p className={styles.reportDone} role="status">Report received. A moderator will review this resource.</p>
                ) : (
                  <form className={styles.reportForm} onSubmit={report}>
                    <label className={styles.reportLabel} htmlFor="report-category">Reason</label>
                    <select id="report-category" name="category" className={formStyles.select} required defaultValue="">
                      <option value="" disabled>Choose a reason</option>
                      {categories.map((category) => <option value={category.id} key={category.id}>{category.label}</option>)}
                    </select>
                    <label className={styles.reportLabel} htmlFor="report-note">What is wrong with this file?</label>
                    <textarea id="report-note" name="report-note" className={formStyles.textarea}
                      placeholder="Wrong course, missing pages, copyright concern..." maxLength={10000} />
                    {reportError ? <p className={formStyles.error} role="alert">{reportError}</p> : null}
                    <button className={`${formStyles.button} ${formStyles.secondary}`} type="submit" disabled={reporting}>Send report</button>
                  </form>
                )}
              </details>
            </>
          )}
        </div>
      </div>
    </dialog>
  );
}
