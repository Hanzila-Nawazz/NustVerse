"use client";

import Link from "next/link";
import { ResourcePreview } from "./ResourcePreview";
import { useEffect, useRef, useState } from "react";
import { api, errorMessage } from "@/lib/api";
import { IfAllowed } from "@/lib/staffSession";
import type { RelatedResource, ReportCategory, ResourceDetail } from "@/lib/api-types";
import { formatDate, termLabel } from "@/lib/archive";
import { courseLabel, NO_CODE } from "@/lib/courseLabel";
import { useBackdropClose } from "@/lib/pointer";
import { validateMaterialUrl } from "@/lib/validation";
import { StatusDot, surface } from "@/components/surface/Surface";
import { Skeleton } from "@/components/ui/Skeleton";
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

type DrawerProps = {
  id: string;
  campus?: string;
  focusDownload?: boolean;
  onClose: () => void;
  onHidden?: (id: string) => void;
};

export function ResourceDetailDrawer(props: DrawerProps) {
  const [relatedId, setRelatedId] = useState<string>();
  const id = relatedId ?? props.id;
  return <ResourceDrawer key={id} {...props} id={id} focusDownload={!relatedId && props.focusDownload}
    onRelated={setRelatedId} />;
}

function ResourceDrawer({ id, campus, focusDownload, onClose, onHidden, onRelated }: DrawerProps & {
  onRelated: (id: string) => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const backdrop = useBackdropClose(onClose);
  const closeRef = useRef<HTMLButtonElement>(null);
  const downloadHeadingRef = useRef<HTMLHeadingElement>(null);
  const [resource, setResource] = useState<ResourceDetail>();
  const [related, setRelated] = useState<{ items?: RelatedResource[]; error?: string }>();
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
    api.related(id, controller.signal).then(({ items }) => {
      if (!controller.signal.aborted) setRelated({ items });
    }).catch((error) => {
      if (!controller.signal.aborted) setRelated({ error: errorMessage(error) });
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
      if (result.auto_hidden) onHidden?.(id);
    } catch (error) {
      setReportError(errorMessage(error));
    } finally {
      setReporting(false);
    }
  }

  const link = resource?.link_url;
  const safeLink = link && !validateMaterialUrl(link) ? link : null;

  return (
    <dialog ref={dialogRef} className={styles.dialog} aria-labelledby="resource-drawer-title" {...backdrop}
      onCancel={(event) => { event.preventDefault(); onClose(); }}>
      <div className={styles.panel}>
        <div className={styles.top}>
          <p className={styles.eyebrow} data-explain="drawer.course">
            {resource ? <>{courseLabel({ code: resource.course_code, title: resource.course_title }).code
              ? <span className={styles.code}>{resource.course_code}</span>
              : <>{resource.course_title} ({NO_CODE})</>}
              {` · ${termLabel(resource.term_season, resource.term_year)} · ${resource.resource_type_name}`}</> : "Archive"}
          </p>
          <button ref={closeRef} type="button" className={styles.close} data-explain="drawer.close" onClick={onClose} aria-label="Close resource details">
            <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" fill="none"
              stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
          </button>
        </div>
        <div className={styles.scroll}>
          <div>
            <h2 id="resource-drawer-title" className={styles.title} data-explain="drawer.title">{resource?.title ?? "Resource details"}</h2>
            {resource ? <p className={styles.course} data-explain="drawer.courseLine">
              <Link href={`/courses/${resource.course_id}`} onClick={onClose}>{resource.course_title}</Link>
              {` · ${[resource.school_abbreviation, campus].filter(Boolean).join(" · ")}`}
            </p> : null}
          </div>
          {!resource ? (loadError ? <p className={surface.error} role="alert">{loadError}</p>
            : <Skeleton label="Loading resource…" variant="lines" count={6} />) : (
            <>
              <dl className={styles.meta}>
                <div data-explain="drawer.instructor"><dt>Instructor</dt><dd>{resource.instructor_name ?? "Unknown instructor"}</dd></div>
                <div data-explain="drawer.uploader"><dt>Uploaded by</dt><dd><Link href={`/users/${resource.uploader_id}`} onClick={onClose}>{resource.uploader_name}</Link>
                  {resource.uploader_year_tag ? ` (${resource.uploader_year_tag})` : ""}</dd></div>
                <div data-explain="drawer.revised"><dt>Last revised</dt><dd>{formatDate(resource.updated_at)}</dd></div>
                <div data-explain="drawer.file"><dt>File</dt><dd>{resource.content_kind === "link" ? "External link" : resource.files.map(
                  (file) => `${file.detected_format?.toUpperCase() ?? file.original_name} · ${formatBytes(file.byte_size)}`,
                ).join(", ")}</dd></div>
              </dl>
              {resource.description || resource.tags.length ? (
                <section className={styles.section} data-explain="drawer.about" aria-labelledby="drawer-about">
                  <h3 id="drawer-about">About this file</h3>
                  {resource.description ? <p>{resource.description}</p> : null}
                  {resource.tags.length ? <p>{resource.tags.map((tag) => tag.name).join(" · ")}</p> : null}
                </section>
              ) : null}
              {resource.files.length ? (
                <section className={styles.verify} data-explain="drawer.verify" aria-labelledby="drawer-verify">
                  <div className={styles.verifyHead}>
                    <h3 id="drawer-verify">Verification</h3>
                    {resource.files.every((file) => file.check_status === "passed") ? <StatusDot explain="drawer.scan" tone="success">Scan passed</StatusDot> : null}
                  </div>
                  <p>Checked for malware, file signatures, and duplicate uploads before publication.</p>
                  {resource.files.map((file) => file.sha256 ? (
                    <dl className={styles.hash} data-explain="drawer.hash" key={file.id}>
                      <dt>{resource.files.length > 1 ? `SHA-256 · ${file.original_name}` : "SHA-256"}</dt>
                      <dd>{file.sha256}</dd>
                    </dl>
                  ) : null)}
                </section>
              ) : null}
              <section className={styles.downloadBlock} data-explain="drawer.download" aria-labelledby="drawer-download">
                <div>
                  <h3 ref={downloadHeadingRef} id="drawer-download" tabIndex={-1}>Download</h3>
                  <p>{hidden ? "This resource has been hidden for review." : "Downloads are limited to verified NUST students."}</p>
                  {downloadError ? <p className={surface.error} data-explain="drawer.downloadError" role="alert">{downloadError}</p> : null}
                  {downloaded ? <p data-explain="drawer.downloaded" role="status">Download requested.</p> : null}
                </div>
                {!hidden && safeLink ? <a className={surface.primary} data-explain="drawer.openLink"
                  href={safeLink} target="_blank" rel="noopener noreferrer">Open material link</a> : null}
                {!hidden && resource.files.length ? <div className={styles.buttons}>
                  {resource.files.map((file) => (
                    <button key={file.id} className={surface.primary} data-explain="drawer.downloadFile" type="button"
                      disabled={downloading} onClick={() => void download(file.id)}>
                      {resource.files.length === 1 ? "Download file" : file.original_name}
                    </button>
                  ))}
                </div> : null}
              </section>
              {!hidden ? <ResourcePreview resourceId={id} files={resource.files} /> : null}
              <section className={styles.section} data-explain="drawer.related" aria-labelledby="drawer-related">
                <h3 id="drawer-related">Related resources</h3>
                {!related ? <Skeleton label="Loading related resources…" variant="lines" count={3} /> : null}
                {related?.error ? <p className={surface.error} role="alert">{related.error}</p> : null}
                {related?.items?.length ? <ul className={styles.related}>
                  {related.items.map((item) => <li key={item.id}>
                    <button type="button" className={styles.relatedButton} data-explain="drawer.relatedItem"
                      onClick={() => onRelated(item.id)}>{item.title}</button>
                    <p>{item.resource_type_name} · {termLabel(item.term_season, item.term_year)}</p>
                  </li>)}
                </ul> : null}
                {related?.items?.length === 0 ? <p>No related resources yet.</p> : null}
              </section>
              {!resource.is_owner && <IfAllowed area="browse" action="edit"><details className={styles.report} data-explain="drawer.report" open={reported || undefined}>
                <summary>Report an issue</summary>
                {reported || resource.has_reported ? (
                  <p className={styles.reportDone} data-explain="drawer.reportDone" role="status">Report received. A moderator will review this resource.</p>
                ) : (
                  <form className={styles.reportForm} onSubmit={report}>
                    <label className={styles.reportLabel} htmlFor="report-category">Reason</label>
                    <select id="report-category" name="category" data-explain="drawer.reportReason" className={surface.select} required defaultValue="">
                      <option value="" disabled>Choose a reason</option>
                      {categories.map((category) => <option value={category.id} key={category.id}>{category.label}</option>)}
                    </select>
                    <label className={styles.reportLabel} htmlFor="report-note">What is wrong with this file?</label>
                    <textarea id="report-note" name="report-note" data-explain="drawer.reportNote" className={surface.textarea}
                      placeholder="Wrong course, missing pages, copyright concern..." maxLength={10000} />
                    {reportError ? <p className={surface.error} data-explain="drawer.reportError" role="alert">{reportError}</p> : null}
                    <button className={surface.secondary} data-explain="drawer.reportSend" type="submit" disabled={reporting}>Send report</button>
                  </form>
                )}
              </details></IfAllowed>}
            </>
          )}
        </div>
      </div>
    </dialog>
  );
}
