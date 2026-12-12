"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { StatusTracker, resourceTone } from "@/components/contribute/StatusTracker";
import { Card, StatusDot, surface } from "@/components/surface/Surface";
import { Icon } from "@/components/ui/Icon";
import { Skeleton } from "@/components/ui/Skeleton";
import { api, errorMessage } from "@/lib/api";
import type { CatalogueRequest, DashboardStats, Upload } from "@/lib/api-types";
import { formatDate, requestLabels, heldLabel, isHeld, statusLabels } from "@/lib/archive";
import { courseShort } from "@/lib/courseLabel";
import { IfAllowed } from "@/lib/staffSession";
import { requestKind } from "@/lib/student";
import styles from "./UploadStatus.module.css";

const shown = 5;
/** How often to look again while a file is still being checked. */
const pollMs = 10000;

type Loaded<T> = { items: T[]; error?: string };

/** The reader's latest uploads with their status, next to their catalogue requests, which are not files. */
export function UploadStatus({ counts, index }: { counts?: DashboardStats["uploads"]; index: number }) {
  const [uploads, setUploads] = useState<Loaded<Upload>>();
  const [requests, setRequests] = useState<Loaded<CatalogueRequest>>();
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [open, setOpen] = useState<string>();

  useEffect(() => {
    const controller = new AbortController();
    const signal = controller.signal;
    let timer: ReturnType<typeof setTimeout>;
    async function load(previous?: Upload[]) {
      let items = previous;
      try {
        items = (await api.uploads(1, signal)).items.slice(0, shown);
        if (signal.aborted) return;
        setUploads({ items });
      } catch (error) {
        if (signal.aborted) return;
        // A failed refresh keeps the rows already on screen.
        if (!items) { setUploads({ items: [], error: errorMessage(error) }); return; }
      }
      if (items.some((item) => item.status === "processing")) timer = setTimeout(() => void load(items), pollMs);
      // The list has no review reason, so read it from the upload itself for the rows that need one.
      const reviewed = await Promise.all(items
        .filter((item) => item.status === "changes_requested" || item.status === "rejected")
        .map((item) => api.manage(item.id, signal).catch(() => undefined)));
      if (signal.aborted) return;
      setReasons(Object.fromEntries(reviewed.flatMap((item) => item?.last_review_reason ? [[item.id, item.last_review_reason]] : [])));
    }
    void load();
    api.catalogueRequests(1, signal).then(({ items }) => setRequests({ items: items.slice(0, shown) })).catch((error) => {
      if (!signal.aborted) setRequests({ items: [], error: errorMessage(error) });
    });
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, []);

  const totals = counts?.total
    ? `${counts.published} published, ${counts.in_review} in review, ${counts.changes_requested} with changes requested`
    : "The current status of each file";
  const showRequests = Boolean(requests?.items.length || requests?.error);

  return (
    <div className={styles.row} data-split={showRequests}>
      <Card icon="upload" title="Your uploads" sub={totals} index={index} id="dash-uploads" explain="dashboard.uploads"
        actions={<Link className={surface.link} data-explain="dashboard.uploadsAll" href="/profile?tab=uploads">See all uploads</Link>}>
        {!uploads ? <Skeleton label="Loading your uploads…" variant="lines" count={3} /> : null}
        {uploads?.error ? <p className={surface.error} role="alert">{uploads.error}</p> : null}
        {uploads && !uploads.error && !uploads.items.length ? (
          <p className={surface.muted} data-explain="dashboard.uploadsEmpty">
            You have not uploaded anything yet.{" "}
            <IfAllowed area="upload" action="edit"><Link className={surface.link} data-explain="dashboard.uploadsStart" href="/contribute">Upload material</Link></IfAllowed>
          </p>
        ) : null}
        {uploads?.items.length ? (
          <ul className={surface.rows}>
            {uploads.items.map((item) => (
              <li key={item.id}>
                <button type="button" className={styles.upload} data-explain="dashboard.uploadRow" aria-expanded={open === item.id}
                  onClick={() => setOpen(open === item.id ? undefined : item.id)}>
                  <span className={styles.title} data-explain="dashboard.uploadTitle">{item.title ?? "Untitled draft"}</span>
                  <span className={styles.course} data-explain="dashboard.uploadCourse">{courseShort({ code: item.course_code, title: item.course_title })}</span>
                  <span className={styles.date} data-explain="dashboard.uploadDate">{formatDate(item.updated_at)}</span>
                  <StatusDot explain="dashboard.uploadStatus" tone={isHeld(item) ? "danger" : resourceTone(item.status)}>{isHeld(item) ? heldLabel : statusLabels[item.status]}</StatusDot>
                  <span className={styles.chevron} data-explain="dashboard.uploadChevron"><Icon name="arrow" size={14} /></span>
                </button>
                {reasons[item.id] && open !== item.id ? (
                  <p className={styles.reason} data-explain="dashboard.uploadFeedback"><b>Reviewer feedback.</b> {reasons[item.id]}</p>
                ) : null}
                {item.status === "draft" ? (
                  <p className={styles.reason} data-explain="dashboard.uploadDraft">Not submitted yet.{" "}
                    <IfAllowed area="upload" action="edit"><Link className={surface.link} data-explain="dashboard.uploadFinish" href={`/contribute?edit=${item.id}`}>Finish upload</Link></IfAllowed>
                  </p>
                ) : null}
                {open === item.id ? <div className={styles.tracker} data-explain="dashboard.uploadTracker"><StatusTracker resourceId={item.id} headingLevel={4} /></div> : null}
              </li>
            ))}
          </ul>
        ) : null}
      </Card>
      {showRequests ? (
        <Card icon="book" title="Your catalogue requests" sub="Entries you asked us to add. These are not files." index={index + 1}
          id="dash-requests" explain="dashboard.requests" actions={<Link className={surface.link} data-explain="dashboard.requestsAll" href="/profile?tab=requests">See all requests</Link>}>
          {requests?.error ? <p className={surface.error} role="alert">{requests.error}</p> : null}
          <ul className={surface.rows}>
            {requests?.items.map((item) => (
              <li key={item.id} className={styles.request} data-explain="dashboard.requestRow">
                <span className={styles.title}>{item.proposed_name}</span>
                <StatusDot explain="dashboard.requestStatus" tone={item.status === "approved" ? "success" : item.status === "rejected" ? "danger" : "blue"}>
                  {requestLabels[item.status]}
                </StatusDot>
                <span className={styles.date}>{requestKind(item)}, sent {formatDate(item.created_at)}</span>
                {item.status === "rejected" && item.review_reason ? (
                  <p className={styles.reason} data-explain="dashboard.requestFeedback"><b>Reviewer feedback.</b> {item.review_reason}</p>
                ) : null}
              </li>
            ))}
          </ul>
        </Card>
      ) : null}
    </div>
  );
}
