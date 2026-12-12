"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { api, errorMessage } from "@/lib/api";
import { openFromRow } from "@/lib/pointer";
import { IfAllowed } from "@/lib/staffSession";
import { courseShort } from "@/lib/courseLabel";
import type { Bookmark, CatalogueRequest, CourseFollow, Page, SupportRequest, Upload } from "@/lib/api-types";
import { formatDate, heldLabel, isHeld, requestLabels, statusLabels } from "@/lib/archive";
import { Badge, type BadgeTone } from "@/components/ui/Badge";
import { ResourceDetailDrawer } from "@/components/browse/ResourceDetailDrawer";
import { StatusTracker } from "@/components/contribute/StatusTracker";
import formStyles from "@/components/ui/form.module.css";
import { Skeleton } from "@/components/ui/Skeleton";
import { Card } from "@/components/ui/Card";
import styles from "./ProfileTabs.module.css";

const tabs = [
  { id: "bookmarks", label: "Saved bookmarks", explain: "profile.tabBookmarks" },
  { id: "uploads", label: "My uploads", explain: "profile.tabUploads" },
  { id: "requests", label: "Requests", explain: "profile.tabRequests" },
  { id: "follows", label: "Course follows", explain: "profile.tabFollows" },
] as const;

type Tab = (typeof tabs)[number]["id"];
type Results =
  | ({ tab: "bookmarks" } & Page<Bookmark>)
  | ({ tab: "uploads" } & Page<Upload>)
  | ({ tab: "requests"; support: SupportRequest[] } & Page<CatalogueRequest>)
  | ({ tab: "follows" } & Page<CourseFollow>);

const emptyLabels: Record<Tab, string> = {
  bookmarks: "No bookmarks yet. Open a resource in the archive and save it for later.",
  uploads: "No uploads yet.",
  requests: "No requests yet. School changes and missing catalogue entries you ask for appear here.",
  follows: "No followed courses yet.",
};

const supportLabels: Record<SupportRequest["category"], string> = {
  school_change: "School change", batch_correction: "Admission year change", account_issue: "Account issue",
  feedback: "Feedback", other: "Support request",
};

const statusTone: Partial<Record<Upload["status"], BadgeTone>> = {
  published: "success",
  pending_review: "warning",
  rejected: "danger",
  check_failed: "danger",
};

/** Most lists send no total. The count is then known only once the last page is loaded. */
function listCount({ items, pagination }: Results) {
  return pagination.total ?? (pagination.has_more ? undefined : (pagination.page - 1) * pagination.per_page + items.length);
}

/** `initialUpload` opens the status of that upload when it is on the first page. */
export function ProfileTabs({ initialTab, initialUpload }: { initialTab?: string; initialUpload?: string }) {
  const [tab, setTab] = useState<Tab>(() => tabs.find(({ id }) => id === initialTab)?.id ?? "bookmarks");
  const [page, setPage] = useState(1);
  const [results, setResults] = useState<Results>();
  const [counts, setCounts] = useState<Partial<Record<Tab, number>>>({});
  const [selected, setSelected] = useState<string>();
  const [confirmDelete, setConfirmDelete] = useState<string>();
  const [tracking, setTracking] = useState(initialUpload);
  const [announcement, setAnnouncement] = useState("");
  const [failure, setFailure] = useState("");
  const [loading, setLoading] = useState(true);
  const [pending, setPending] = useState(false);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const signal = controller.signal;
    const load: Promise<Results> = tab === "bookmarks" ? api.bookmarks(page, signal).then((data) => ({ ...data, tab }))
      : tab === "uploads" ? api.uploads(page, signal).then((data) => ({ ...data, tab }))
      : tab === "requests" ? Promise.all([api.catalogueRequests(page, signal), api.supportRequests(1, signal)])
          .then(([data, support]) => ({ ...data, tab, support: page === 1 ? support.items : [] }))
      : api.courseFollows(page, signal).then((data) => ({ ...data, tab }));
    load.then((data) => {
      if (signal.aborted) return;
      setResults(data);
      setCounts((previous) => ({ ...previous, [data.tab]: data.tab === "requests" && page > 1 ? previous.requests
        : listCount(data) === undefined ? undefined : listCount(data)! + (data.tab === "requests" ? data.support.length : 0) }));
      setLoading(false);
    }).catch((error) => {
      if (!signal.aborted) {
        setFailure(errorMessage(error));
        setLoading(false);
      }
    });
    return () => controller.abort();
  }, [tab, page, reload]);

  // A link such as /profile?tab=uploads opens at the list, not at the profile form above it.
  // It scrolls again after the first load, because the short loading list can stop the page too early.
  const section = useRef<HTMLDivElement>(null);
  const scrollToList = useRef(tabs.some(({ id }) => id === initialTab));
  useEffect(() => {
    if (!scrollToList.current) return;
    const row = initialUpload ? document.getElementById(`upload-${initialUpload}`) : null;
    (row ?? section.current)?.scrollIntoView({ block: "start" });
    if (!loading) scrollToList.current = false;
  }, [loading, initialUpload]);

  function show(nextTab: Tab, nextPage: number) {
    if (tab === nextTab && page === nextPage) return;
    setTab(nextTab);
    setPage(nextPage);
    setTracking(undefined);
    setConfirmDelete(undefined);
    setResults(undefined);
    setLoading(true);
    setFailure("");
  }

  function handleTabKey(event: React.KeyboardEvent<HTMLButtonElement>, index: number) {
    if (!["ArrowRight", "ArrowLeft", "Home", "End"].includes(event.key) || pending) return;
    event.preventDefault();
    let next = index;
    if (event.key === "ArrowRight") next = (index + 1) % tabs.length;
    if (event.key === "ArrowLeft") next = (index - 1 + tabs.length) % tabs.length;
    if (event.key === "Home") next = 0;
    if (event.key === "End") next = tabs.length - 1;
    show(tabs[next].id, 1);
    document.getElementById(`profile-tab-${tabs[next].id}`)?.focus();
  }

  async function remove(bookmark: Bookmark) {
    setPending(true);
    setFailure("");
    try {
      await api.bookmark(bookmark.resource_id, false);
      setAnnouncement(`${bookmark.title} removed from bookmarks.`);
      if (results?.items.length === 1 && page > 1) show("bookmarks", page - 1);
      else {
        setLoading(true);
        setReload((value) => value + 1);
      }
    } catch (error) {
      setFailure(errorMessage(error));
    } finally {
      setPending(false);
    }
  }

  async function deleteDraft(upload: Upload) {
    setPending(true);
    setFailure("");
    try {
      await api.deleteDraft(upload.id);
      setConfirmDelete(undefined);
      setAnnouncement("Draft deleted.");
      if (results?.items.length === 1 && page > 1) show("uploads", page - 1);
      else setReload((value) => value + 1);
    } catch (error) {
      setFailure(errorMessage(error));
    } finally {
      setPending(false);
    }
  }

  return (
    <div id="library" ref={section} className={styles.section}>
    <Card icon="bookmark" title="Saved and submitted" titleId="library-title" index={3}
      sub="Bookmarks, uploads, requests and followed courses on your account" explain="profile.library">
      <div className={styles.tabs} data-explain="profile.tabs" role="tablist" aria-label="Profile library">
        {tabs.map((item, index) => (
          <button key={item.id} id={`profile-tab-${item.id}`} role="tab" type="button"
            aria-selected={tab === item.id} aria-controls={`profile-panel-${item.id}`} tabIndex={tab === item.id ? 0 : -1}
            className={styles.tab} data-explain={item.explain} disabled={pending} onClick={() => show(item.id, 1)}
            onKeyDown={(event) => handleTabKey(event, index)}>
            {item.label}
            {counts[item.id] !== undefined ? <span className={styles.tabCount} data-explain="profile.tabCount">{counts[item.id]}</span> : null}
          </button>
        ))}
      </div>
      {tabs.map(({ id }) => (
        <div key={id} id={`profile-panel-${id}`} role="tabpanel" aria-labelledby={`profile-tab-${id}`}
          hidden={tab !== id} tabIndex={0} className={styles.panel}>
          {tab === id && loading ? <Skeleton label="Loading…" variant="list" count={3} /> : null}
          {tab === id && failure ? <p className={formStyles.error} data-explain="profile.error" role="alert">{failure}</p> : null}
          {results?.tab === id && !loading ? (
            <>
              {results.items.length || (results.tab === "requests" && results.support.length) ? (
                <ul className={styles.list}>
                  {results.tab === "bookmarks" ? results.items.map((item) => (
                    <li className={`${styles.item} ${styles.openRow}`} data-explain="profile.bookmarkRow" key={item.resource_id}
                      onClick={(event) => openFromRow(event, () => setSelected(item.resource_id))}>
                      <p className={styles.meta}>
                        <span className={styles.code}>{courseShort({ code: item.course_code, title: item.course_title })}</span>
                        <span aria-hidden="true">·</span><span>{item.resource_type_name}</span>
                      </p>
                      <h3 className={styles.itemTitle}>
                        <button type="button" className={styles.titleButton} data-explain="profile.bookmarkTitle" onClick={() => setSelected(item.resource_id)}
                          aria-haspopup="dialog">{item.title}</button>
                      </h3>
                      <p className={styles.byline}>{item.course_title}</p>
                      <div className={styles.itemFooter}>
                        <span className={styles.savedDate} data-explain="profile.savedDate">Saved {formatDate(item.bookmarked_at)}</span>
                        <IfAllowed area="browse" action="remove"><button type="button" className={`${formStyles.button} ${formStyles.secondary} ${formStyles.small}`}
                          data-explain="profile.bookmarkRemove" disabled={pending} onClick={() => void remove(item)}>Remove</button></IfAllowed>
                      </div>
                    </li>
                  )) : null}
                  {results.tab === "uploads" ? results.items.map((upload) => (
                    <li className={`${styles.item} ${styles.openRow}`} data-explain="profile.uploadRow" id={`upload-${upload.id}`} key={upload.id}
                      onClick={(event) => openFromRow(event, () => setTracking(upload.id))}>
                      <div className={styles.uploadTop}>
                        <p className={styles.meta}>
                          <span className={styles.code}>{courseShort({ code: upload.course_code, title: upload.course_title })}</span><span aria-hidden="true">·</span><span>{upload.resource_type_name}</span>
                        </p>
                        <Badge explain="profile.uploadBadge" tone={isHeld(upload) ? "danger" : statusTone[upload.status] ?? "neutral"}>{isHeld(upload) ? heldLabel : statusLabels[upload.status]}</Badge>
                      </div>
                      <h3 className={styles.uploadTitle}>{upload.title ?? "Untitled draft"}</h3>
                      <p className={styles.byline} data-explain="profile.uploadUpdated">Updated {formatDate(upload.updated_at)} · Reference <span className={styles.ref} data-explain="profile.uploadRef">{upload.id}</span></p>
                      {upload.status === "draft" ? <p data-explain="profile.uploadDraft">Not submitted, so reviewers cannot see it yet. Finish the upload to send it for review.</p> : null}
                      <button type="button" className={`${formStyles.button} ${formStyles.secondary} ${formStyles.small}`}
                        data-explain="profile.viewStatus" aria-expanded={tracking === upload.id}
                        onClick={() => setTracking(tracking === upload.id ? undefined : upload.id)}>View status</button>
                      {(upload.status === "draft" || upload.status === "changes_requested") ? (
                        <div className={styles.itemFooter}>
                          <IfAllowed area="upload" action="edit"><Link href={`/contribute?edit=${upload.id}`} data-explain={upload.status === "draft" ? "profile.finishUpload" : "profile.editUpload"}
                            className={`${formStyles.button} ${formStyles.secondary} ${formStyles.small}`}>{upload.status === "draft" ? "Finish upload" : "Edit upload"}</Link></IfAllowed>
                          {upload.status === "draft" && confirmDelete !== upload.id ? <button type="button" data-explain="profile.deleteDraft"
                            className={`${formStyles.button} ${formStyles.secondary} ${formStyles.small}`}
                            disabled={pending} onClick={() => setConfirmDelete(upload.id)}>Delete draft</button> : null}
                          {confirmDelete === upload.id ? <div className={formStyles.actions} data-explain="profile.confirmDelete">
                            <p>Delete this draft and its files?</p>
                            <button type="button" className={`${formStyles.button} ${formStyles.primary} ${formStyles.small}`}
                              data-explain="profile.confirmDeleteButton" disabled={pending} onClick={() => void deleteDraft(upload)}>Confirm deletion</button>
                            <button type="button" className={`${formStyles.button} ${formStyles.secondary} ${formStyles.small}`}
                              data-explain="profile.cancelDelete" disabled={pending} onClick={() => setConfirmDelete(undefined)}>Cancel</button>
                          </div> : null}
                        </div>
                      ) : null}
                      {tracking === upload.id ? <StatusTracker resourceId={upload.id} headingLevel={4} /> : null}
                    </li>
                  )) : null}
                  {results.tab === "requests" ? results.support.map((item) => (
                    <li className={styles.item} data-explain="profile.supportRow" key={item.id}>
                      <div className={styles.uploadTop}>
                        <h3 className={styles.uploadTitle}>{supportLabels[item.category]}</h3>
                        <Badge explain="profile.supportBadge" tone={item.status === "approved" ? "success" : item.status === "rejected" ? "danger" : "warning"}>
                          {item.status === "approved" ? "Approved" : item.status === "rejected" ? "Not accepted" : "Waiting for an administrator"}
                        </Badge>
                      </div>
                      <p className={styles.byline}>{item.requested_year ? `${item.requested_year} · ` : ""}{formatDate(item.created_at)}</p>
                      <p data-explain="profile.requestReason">{item.reason}</p>
                      {item.review_reason ? <p data-explain="profile.reviewNote">Reviewer: {item.review_reason}</p> : null}
                    </li>
                  )) : null}
                  {results.tab === "requests" ? results.items.map((item) => (
                    <li className={styles.item} data-explain="profile.requestRow" key={item.id}>
                      <div className={styles.uploadTop}>
                        <h3 className={styles.uploadTitle}>{item.proposed_name}</h3>
                        <Badge explain="profile.requestBadge" tone={item.status === "approved" ? "success" : item.status === "rejected" ? "danger" : "warning"}>
                          {requestLabels[item.status]}
                        </Badge>
                      </div>
                      <p className={styles.byline}>{item.proposed_code ? `${item.proposed_code} · ` : ""}{formatDate(item.created_at)}</p>
                      {item.details ? <p data-explain="profile.requestReason">{item.details}</p> : null}
                      {item.review_reason ? <p data-explain="profile.reviewNote">Reviewer: {item.review_reason}</p> : null}
                    </li>
                  )) : null}
                  {results.tab === "follows" ? results.items.map((item) => (
                    <li className={styles.item} data-explain="profile.followRow" key={item.course_id}>
                      <p className={styles.meta}><span className={styles.code}>{courseShort({ code: item.course_code, title: item.course_title })}</span><span aria-hidden="true">·</span><span>{item.school_abbreviation}</span></p>
                      <h3 className={styles.itemTitle}><Link href={`/courses/${item.course_id}`} data-explain="profile.followLink">{item.course_title}</Link></h3>
                      <p className={styles.byline}>Followed {formatDate(item.followed_at)}</p>
                    </li>
                  )) : null}
                </ul>
              ) : <p className={styles.empty} data-explain="profile.empty">{emptyLabels[id]}</p>}
              {page > 1 || results.pagination.has_more ? (
                <div className={formStyles.actions} data-explain="pager.nav">
                  <button className={`${formStyles.button} ${formStyles.secondary}`} type="button" data-explain="pager.previous"
                    disabled={pending || page === 1} onClick={() => show(id, page - 1)}>Previous</button>
                  <button className={`${formStyles.button} ${formStyles.secondary}`} type="button" data-explain="pager.next"
                    disabled={pending || page >= 500 || !results.pagination.has_more} onClick={() => show(id, page + 1)}>Next</button>
                </div>
              ) : null}
            </>
          ) : null}
        </div>
      ))}
      <p className={styles.srStatus} role="status" aria-live="polite">{announcement}</p>
      {selected ? <ResourceDetailDrawer id={selected} onClose={() => setSelected(undefined)} /> : null}
    </Card>
    </div>
  );
}
