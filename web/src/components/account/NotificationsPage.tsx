"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { api, errorMessage } from "@/lib/api";
import type { Notification } from "@/lib/api-types";
import {
  isCourseNotification, isUploadNotification, notificationGroup, notificationMeta, notificationSentence,
  notificationsChanged, notificationTarget, notificationText, notificationTone, notificationWhen, startOfWeek,
  type NotificationGroup, type NotificationTone,
} from "@/lib/notifications";
import { ResourceDetailDrawer } from "@/components/browse/ResourceDetailDrawer";
import { Card, cardStyles } from "@/components/ui/Card";
import { Icon, type IconName } from "@/components/ui/Icon";
import { Skeleton } from "@/components/ui/Skeleton";
import formStyles from "@/components/ui/form.module.css";
import styles from "./Notifications.module.css";

type Loaded = { items: Notification[]; page: number; more: boolean };
type Filter = "all" | "unread" | "uploads" | "courses";

const filters: { id: Filter; label: string; explain: string }[] = [
  { id: "all", label: "All", explain: "inbox.filterAll" },
  { id: "unread", label: "Unread", explain: "inbox.filterUnread" },
  { id: "uploads", label: "My uploads", explain: "inbox.filterUploads" },
  { id: "courses", label: "New in my courses", explain: "inbox.filterCourses" },
];

const emptyText: Record<Filter, string> = {
  all: "No notifications yet. When an upload is reviewed or a course you follow gets new material, it shows here.",
  unread: "Nothing unread. You are all caught up.",
  uploads: "No updates on your uploads in what has loaded so far.",
  courses: "No new material in your followed courses in what has loaded so far.",
};

const groupOrder: NotificationGroup[] = ["Today", "Yesterday", "Earlier this week", "Older"];

const toneIcon: Record<NotificationTone, IconName> = {
  published: "check",
  changes: "clock",
  rejected: "close",
  course: "file",
  review: "layers",
  other: "bell",
};

function matches(item: Notification, filter: Filter) {
  if (filter === "unread") return !item.is_read;
  if (filter === "uploads") return isUploadNotification(item);
  if (filter === "courses") return isCourseNotification(item);
  return true;
}

export function NotificationsPage() {
  const router = useRouter();
  const [loaded, setLoaded] = useState<Loaded>();
  const [unread, setUnread] = useState<number>();
  const [filter, setFilter] = useState<Filter>("all");
  const [loadingMore, setLoadingMore] = useState(false);
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState("");
  const [announcement, setAnnouncement] = useState("");
  const [drawer, setDrawer] = useState<string>();
  // Fixed per render pass so grouping and relative times agree.
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const controller = new AbortController();
    const signal = controller.signal;
    api.notifications(1, signal).then((page) => {
      if (!signal.aborted) setLoaded({ items: page.items, page: 1, more: page.pagination.has_more });
    }).catch((error) => {
      if (!signal.aborted) setFailure(errorMessage(error));
    });
    return () => controller.abort();
  }, []);

  // Refresh relative times once a minute.
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  // Keep the unread total in step with the header bell.
  useEffect(() => {
    let controller: AbortController | undefined;
    function load() {
      controller?.abort();
      const signal = (controller = new AbortController()).signal;
      api.unreadCount(signal).then(({ unread_count }) => {
        if (!signal.aborted) setUnread(unread_count);
      }).catch(() => undefined);
    }
    load();
    window.addEventListener(notificationsChanged, load);
    return () => {
      controller?.abort();
      window.removeEventListener(notificationsChanged, load);
    };
  }, []);

  async function loadMore() {
    if (!loaded) return;
    setLoadingMore(true);
    setFailure("");
    try {
      const next = await api.notifications(loaded.page + 1);
      setLoaded((current) => {
        if (!current) return current;
        const seen = new Set(current.items.map((item) => item.id));
        return {
          items: [...current.items, ...next.items.filter((item) => !seen.has(item.id))],
          page: current.page + 1,
          more: next.pagination.has_more && current.page + 1 < 500,
        };
      });
      setAnnouncement(`${next.items.length} more notifications loaded.`);
    } catch (error) {
      setFailure(errorMessage(error));
    } finally {
      setLoadingMore(false);
    }
  }

  async function markAllRead() {
    setPending(true);
    setFailure("");
    try {
      await api.readAllNotifications();
      setLoaded((current) => current && { ...current, items: current.items.map((item) => ({ ...item, is_read: true })) });
      setUnread(0);
      setAnnouncement("All notifications marked as read.");
      window.dispatchEvent(new Event(notificationsChanged));
    } catch (error) {
      setFailure(errorMessage(error));
    } finally {
      setPending(false);
    }
  }

  async function open(item: Notification) {
    const target = notificationTarget(item);
    if (!item.is_read) {
      setLoaded((current) => current && {
        ...current, items: current.items.map((row) => row.id === item.id ? { ...row, is_read: true } : row),
      });
      try {
        await api.readNotification(item.id);
        setAnnouncement("Notification marked as read.");
        window.dispatchEvent(new Event(notificationsChanged));
      } catch (error) {
        setFailure(errorMessage(error));
      }
    }
    if (target?.kind === "resource") setDrawer(target.id);
    else if (target?.kind === "href") router.push(target.href);
  }

  const items = useMemo(() => loaded?.items ?? [], [loaded]);
  const visible = items.filter((item) => matches(item, filter));
  const groups = groupOrder
    .map((group) => ({ group, rows: visible.filter((item) => notificationGroup(item.created_at, now) === group) }))
    .filter(({ rows }) => rows.length);

  const week = useMemo(() => {
    const start = startOfWeek(now).getTime();
    const thisWeek = items.filter((item) => new Date(item.created_at).getTime() >= start);
    return {
      published: thisWeek.filter((item) => notificationTone(item) === "published").length,
      changes: thisWeek.filter((item) => notificationTone(item) === "changes").length,
      files: thisWeek.filter((item) => notificationTone(item) === "course").length,
    };
  }, [items, now]);

  const sub = unread === undefined ? "Updates on your uploads and followed courses"
    : unread ? `${unread} unread` : "Everything is read";

  return (
    <div className={cardStyles.page}>
      <div className={styles.layout}>
        <Card icon="bell" title="Notifications" sub={sub} titleId="notifications-title" className={styles.main} explain="inbox.list"
          actions={<button type="button" className={`${formStyles.button} ${formStyles.secondary}`} data-explain="inbox.markAll"
            disabled={pending || !unread} onClick={() => void markAllRead()}>
            <Icon name="check" size={16} /> Mark all as read
          </button>}>
          <div className={styles.segments} data-explain="inbox.filters" role="group" aria-label="Filter notifications">
            {filters.map((item) => (
              <button key={item.id} type="button" className={styles.segment} data-explain={item.explain} aria-pressed={filter === item.id}
                onClick={() => setFilter(item.id)}>
                {item.label}
              </button>
            ))}
          </div>

          {failure ? <p className={formStyles.error} data-explain="inbox.error" role="alert">{failure}</p> : null}
          {!loaded && !failure ? <Skeleton label="Loading notifications…" variant="list" count={5} /> : null}
          {loaded && !visible.length ? <p className={cardStyles.empty} data-explain="inbox.empty">{emptyText[filter]}</p> : null}

          <div key={filter} className={styles.groups}>
            {groups.map(({ group, rows }) => (
              <section key={group} className={styles.group} aria-label={group}>
                <h3 className={styles.groupTitle} data-explain="inbox.group">{group}</h3>
                <ul className={styles.rows}>
                  {rows.map((item, index) => {
                    const sentence = notificationSentence(item);
                    const meta = notificationMeta(item);
                    const tone = notificationTone(item);
                    return (
                      <li key={item.id} className={styles.rise} style={{ ["--i" as string]: Math.min(index, 8) }}>
                        <button type="button" className={styles.row} data-explain="inbox.row" data-unread={!item.is_read || undefined}
                          onClick={() => void open(item)}
                          aria-label={`${item.is_read ? "" : "Unread. "}${notificationText(item)}.${meta ? ` ${meta}.` : ""}`}>
                          <span className={styles.tile} data-explain="inbox.icon" data-tone={tone} aria-hidden="true">
                            <Icon name={toneIcon[tone]} size={17} />
                          </span>
                          <span className={styles.text}>
                            <span className={styles.sentence}>
                              {sentence.before}<b>{sentence.title}</b>{sentence.after}
                            </span>
                            {meta ? <span className={styles.meta} data-explain="inbox.meta">{meta}</span> : null}
                          </span>
                          <span className={styles.when}>
                            <time dateTime={item.created_at} data-explain="inbox.when">{notificationWhen(item.created_at, now)}</time>
                            {!item.is_read ? <span className={styles.dot} data-explain="inbox.unreadDot" aria-hidden="true" /> : null}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))}
          </div>

          {loaded?.more ? (
            <div className={styles.more}>
              <button type="button" className={`${formStyles.button} ${formStyles.secondary}`} data-explain="inbox.more"
                disabled={loadingMore} onClick={() => void loadMore()}>
                {loadingMore ? "Loading…" : "Load older notifications"}
              </button>
            </div>
          ) : null}
        </Card>

        <aside className={styles.side} aria-label="Summary">
          <section className={styles.week} data-explain="inbox.week" aria-labelledby="week-title">
            <h2 id="week-title" className={styles.weekTitle}>This week</h2>
            <p className={styles.weekSub}>From your latest notifications, since Monday</p>
            <dl className={styles.weekStats}>
              <div data-explain="inbox.weekPublished"><dt>Uploads published</dt><dd>{loaded ? week.published : "–"}</dd></div>
              <div data-explain="inbox.weekChanges"><dt>Changes requested</dt><dd>{loaded ? week.changes : "–"}</dd></div>
              <div data-explain="inbox.weekFiles"><dt>New files in courses you follow</dt><dd>{loaded ? week.files : "–"}</dd></div>
            </dl>
          </section>
          <EmailCard />
        </aside>
      </div>
      <p className="srOnly" role="status" aria-live="polite">{announcement}</p>
      {drawer ? <ResourceDetailDrawer id={drawer} onClose={() => setDrawer(undefined)} /> : null}
    </div>
  );
}

function EmailCard() {
  const [enabled, setEnabled] = useState<boolean>();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    api.notificationPreferences(controller.signal).then(({ email_enabled }) => {
      if (!controller.signal.aborted) setEnabled(email_enabled);
    }).catch(() => {
      if (!controller.signal.aborted) setFailed(true);
    });
    return () => controller.abort();
  }, []);

  return (
    <Card icon="mail" title="Email notifications" index={1} explain="inbox.email"
      sub={enabled === undefined ? (failed ? "Could not load your preference" : "Checking…")
        : enabled ? "On for review decisions on your uploads" : "Off. You only see updates here"}>
      <p className={styles.emailState} data-explain="inbox.emailState" data-on={enabled || undefined}>
        <span className={styles.emailDot} aria-hidden="true" />
        {enabled === undefined ? "Unknown" : enabled ? "Emails are on" : "Emails are off"}
      </p>
      <Link className={styles.emailLink} data-explain="inbox.emailLink" href="/settings">
        Change in settings <Icon name="arrow" size={15} />
      </Link>
    </Card>
  );
}
