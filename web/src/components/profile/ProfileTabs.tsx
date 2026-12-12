"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { api, errorMessage } from "@/lib/api";
import type { Bookmark, CatalogueRequest, CourseFollow, Notification, Page, Upload } from "@/lib/api-types";
import { formatDate, statusLabels } from "@/lib/archive";
import { notificationsChanged } from "@/lib/notifications";
import { NotificationSettings } from "./NotificationSettings";
import { Badge, type BadgeTone } from "@/components/ui/Badge";
import { ResourceDetailDrawer } from "@/components/browse/ResourceDetailDrawer";
import { StatusTracker } from "@/components/contribute/StatusTracker";
import formStyles from "@/components/ui/form.module.css";
import { Skeleton } from "@/components/ui/Skeleton";
import styles from "./ProfileTabs.module.css";

const tabs = [
  { id: "bookmarks", label: "Saved bookmarks" },
  { id: "uploads", label: "My uploads" },
  { id: "notifications", label: "Notifications" },
  { id: "requests", label: "Catalogue requests" },
  { id: "follows", label: "Course follows" },
] as const;

type Tab = (typeof tabs)[number]["id"];
type Results =
  | ({ tab: "bookmarks" } & Page<Bookmark>)
  | ({ tab: "uploads" } & Page<Upload>)
  | ({ tab: "notifications" } & Page<Notification>)
  | ({ tab: "requests" } & Page<CatalogueRequest>)
  | ({ tab: "follows" } & Page<CourseFollow>);

const emptyLabels: Record<Tab, string> = {
  bookmarks: "No bookmarks yet. Open a resource in the archive and save it for later.",
  uploads: "No uploads yet.",
  notifications: "No notifications yet.",
  requests: "No catalogue requests yet.",
  follows: "No followed courses yet.",
};
const requestLabels: Record<CatalogueRequest["status"], string> = {
  pending_moderator: "Awaiting moderator review",
  pending_admin: "Awaiting administrator review",
  approved: "Approved",
  rejected: "Rejected",
};

const statusTone: Partial<Record<Upload["status"], BadgeTone>> = {
  published: "success",
  pending_review: "warning",
  rejected: "danger",
  check_failed: "danger",
};

function notificationLabel(item: Notification) {
  // Status notifications carry the new state as `status`; older events used `to`.
  const state = item.payload.status ?? item.payload.to;
  if (typeof state === "string" && Object.hasOwn(statusLabels, state)) {
    return statusLabels[state as Upload["status"]];
  }
  return item.kind.replaceAll("_", " ").replaceAll(".", " ");
}

export function ProfileTabs({ initialTab }: { initialTab?: string }) {
  const [tab, setTab] = useState<Tab>(() => tabs.find(({ id }) => id === initialTab)?.id ?? "bookmarks");
  const [page, setPage] = useState(1);
  const [results, setResults] = useState<Results>();
  const [counts, setCounts] = useState<Partial<Record<Tab, number>>>({});
  const [selected, setSelected] = useState<string>();
  const [confirmDelete, setConfirmDelete] = useState<string>();
  const [tracking, setTracking] = useState<string>();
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
      : tab === "requests" ? api.catalogueRequests(page, signal).then((data) => ({ ...data, tab }))
      : tab === "follows" ? api.courseFollows(page, signal).then((data) => ({ ...data, tab }))
      : api.notifications(page, signal).then((data) => ({ ...data, tab }));
    load.then((data) => {
      if (signal.aborted) return;
      setResults(data);
      setCounts((previous) => ({ ...previous, [data.tab]: data.pagination.total }));
      setLoading(false);
    }).catch((error) => {
      if (!signal.aborted) {
        setFailure(errorMessage(error));
        setLoading(false);
      }
    });
    return () => controller.abort();
  }, [tab, page, reload]);

  useEffect(() => {
    if (tab !== "notifications") return;
    function refresh() { setReload((value) => value + 1); }
    window.addEventListener(notificationsChanged, refresh);
    return () => window.removeEventListener(notificationsChanged, refresh);
  }, [tab]);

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

  async function markRead(notification: Notification) {
    setPending(true);
    setFailure("");
    try {
      await api.readNotification(notification.id);
      setResults((current) => current?.tab === "notifications" ? {
        ...current,
        items: current.items.map((item) => item.id === notification.id ? { ...item, is_read: true } : item),
      } : current);
      setAnnouncement("Notification marked as read.");
      window.dispatchEvent(new Event(notificationsChanged));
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

  async function markAllRead() {
    setPending(true);
    setFailure("");
    try {
      await api.readAllNotifications();
      setAnnouncement("All notifications marked as read.");
      window.dispatchEvent(new Event(notificationsChanged));
    } catch (error) {
      setFailure(errorMessage(error));
    } finally {
      setPending(false);
    }
  }

  return (
    <section id="library" className={`${styles.section} reveal`} aria-labelledby="library-title" style={{ ["--i" as string]: 3 }}>
      <div className={styles.head}>
        <div><p className={styles.eyebrow}>Your library</p><h2 id="library-title">Saved and submitted</h2></div>
        <p className={styles.headNote}>Bookmarks and uploads are attached to your verified NUST account.</p>
      </div>
      <div className={styles.tabs} role="tablist" aria-label="Profile library">
        {tabs.map((item, index) => (
          <button key={item.id} id={`profile-tab-${item.id}`} role="tab" type="button"
            aria-selected={tab === item.id} aria-controls={`profile-panel-${item.id}`} tabIndex={tab === item.id ? 0 : -1}
            className={styles.tab} disabled={pending} onClick={() => show(item.id, 1)}
            onKeyDown={(event) => handleTabKey(event, index)}>
            {item.label}
            {counts[item.id] !== undefined ? <span className={styles.tabCount}>{counts[item.id]}</span> : null}
          </button>
        ))}
      </div>
      {tabs.map(({ id }) => (
        <div key={id} id={`profile-panel-${id}`} role="tabpanel" aria-labelledby={`profile-tab-${id}`}
          hidden={tab !== id} tabIndex={0} className={styles.panel}>
          {tab === id && loading ? <Skeleton label="Loading…" variant="list" count={3} /> : null}
          {tab === id && failure ? <p className={formStyles.error} role="alert">{failure}</p> : null}
          {tab === id && id === "notifications" ? <NotificationSettings /> : null}
          {results?.tab === id && !loading ? (
            <>
              {results.tab === "notifications" && results.items.length ? <button type="button"
                className={`${formStyles.button} ${formStyles.secondary}`} disabled={pending}
                onClick={() => void markAllRead()}>Mark all as read</button> : null}
              {results.items.length ? (
                <ul className={styles.list}>
                  {results.tab === "bookmarks" ? results.items.map((item) => (
                    <li className={styles.item} key={item.resource_id}>
                      <p className={styles.meta}>
                        <span className={styles.code}>{item.course_code}</span>
                        <span aria-hidden="true">•</span><span>{item.resource_type_name}</span>
                      </p>
                      <h3 className={styles.itemTitle}>
                        <button type="button" className={styles.titleButton} onClick={() => setSelected(item.resource_id)}
                          aria-haspopup="dialog">{item.title}</button>
                      </h3>
                      <p className={styles.byline}>{item.course_title}</p>
                      <div className={styles.itemFooter}>
                        <span className={styles.savedDate}>Saved {formatDate(item.bookmarked_at)}</span>
                        <button type="button" className={`${formStyles.button} ${formStyles.secondary} ${formStyles.small}`}
                          disabled={pending} onClick={() => void remove(item)}>Remove</button>
                      </div>
                    </li>
                  )) : null}
                  {results.tab === "uploads" ? results.items.map((upload) => (
                    <li className={styles.item} key={upload.id}>
                      <div className={styles.uploadTop}>
                        <p className={styles.meta}>
                          <span className={styles.code}>{upload.course_code}</span><span>{upload.resource_type_name}</span>
                        </p>
                        <Badge tone={statusTone[upload.status] ?? "neutral"}>{statusLabels[upload.status]}</Badge>
                      </div>
                      <h3 className={styles.uploadTitle}>{upload.title ?? "Untitled draft"}</h3>
                      <p className={styles.byline}>Reference {upload.id} / Updated {formatDate(upload.updated_at)}</p>
                      <button type="button" className={`${formStyles.button} ${formStyles.secondary} ${formStyles.small}`}
                        aria-expanded={tracking === upload.id}
                        onClick={() => setTracking(tracking === upload.id ? undefined : upload.id)}>View status</button>
                      {(upload.status === "draft" || upload.status === "changes_requested") ? (
                        <div className={styles.itemFooter}>
                          <Link href={`/contribute?edit=${upload.id}`}
                            className={`${formStyles.button} ${formStyles.secondary} ${formStyles.small}`}>Edit upload</Link>
                          {upload.status === "draft" && confirmDelete !== upload.id ? <button type="button"
                            className={`${formStyles.button} ${formStyles.secondary} ${formStyles.small}`}
                            disabled={pending} onClick={() => setConfirmDelete(upload.id)}>Delete draft</button> : null}
                          {confirmDelete === upload.id ? <div className={formStyles.actions}>
                            <p>Delete this draft and its files?</p>
                            <button type="button" className={`${formStyles.button} ${formStyles.primary} ${formStyles.small}`}
                              disabled={pending} onClick={() => void deleteDraft(upload)}>Confirm deletion</button>
                            <button type="button" className={`${formStyles.button} ${formStyles.secondary} ${formStyles.small}`}
                              disabled={pending} onClick={() => setConfirmDelete(undefined)}>Cancel</button>
                          </div> : null}
                        </div>
                      ) : null}
                      {tracking === upload.id ? <StatusTracker resourceId={upload.id} headingLevel={4} /> : null}
                    </li>
                  )) : null}
                  {results.tab === "notifications" ? results.items.map((item) => (
                    <li className={styles.item} key={item.id}>
                      <div className={styles.uploadTop}>
                        <h3 className={styles.uploadTitle}>{item.resource_title ?? item.course_title ?? "Archive notification"}</h3>
                        <Badge tone={item.is_read ? "neutral" : "blue"}>{item.is_read ? "Read" : "Unread"}</Badge>
                      </div>
                      <p className={styles.byline}>{notificationLabel(item)} / {formatDate(item.created_at)}</p>
                      {!item.is_read ? <button type="button" className={`${formStyles.button} ${formStyles.secondary} ${formStyles.small}`}
                        disabled={pending} onClick={() => void markRead(item)}>Mark read</button> : null}
                    </li>
                  )) : null}
                  {results.tab === "requests" ? results.items.map((item) => (
                    <li className={styles.item} key={item.id}>
                      <div className={styles.uploadTop}>
                        <h3 className={styles.uploadTitle}>{item.proposed_name}</h3>
                        <Badge tone={item.status === "approved" ? "success" : item.status === "rejected" ? "danger" : "warning"}>
                          {requestLabels[item.status]}
                        </Badge>
                      </div>
                      <p className={styles.byline}>{item.proposed_code ? `${item.proposed_code} / ` : ""}{formatDate(item.created_at)}</p>
                      {item.details ? <p>{item.details}</p> : null}
                      {item.review_reason ? <p>{item.review_reason}</p> : null}
                    </li>
                  )) : null}
                  {results.tab === "follows" ? results.items.map((item) => (
                    <li className={styles.item} key={item.course_id}>
                      <p className={styles.meta}>{item.course_code} / {item.school_abbreviation}</p>
                      <h3 className={styles.itemTitle}><Link href={`/courses/${item.course_id}`}>{item.course_title}</Link></h3>
                      <p className={styles.byline}>Followed {formatDate(item.followed_at)}</p>
                    </li>
                  )) : null}
                </ul>
              ) : <p className={styles.empty}>{emptyLabels[id]}</p>}
              {page > 1 || results.pagination.has_more ? (
                <div className={formStyles.actions}>
                  <button className={`${formStyles.button} ${formStyles.secondary}`} type="button"
                    disabled={pending || page === 1} onClick={() => show(id, page - 1)}>Previous</button>
                  <button className={`${formStyles.button} ${formStyles.secondary}`} type="button"
                    disabled={pending || page >= 500 || !results.pagination.has_more} onClick={() => show(id, page + 1)}>Next</button>
                </div>
              ) : null}
            </>
          ) : null}
        </div>
      ))}
      <p className={styles.srStatus} role="status" aria-live="polite">{announcement}</p>
      {selected ? <ResourceDetailDrawer id={selected} onClose={() => setSelected(undefined)} /> : null}
    </section>
  );
}
