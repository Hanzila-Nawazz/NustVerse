"use client";

import Link from "next/link";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { api, errorMessage } from "@/lib/api";
import type { Notification } from "@/lib/api-types";
import {
  notificationMeta, notificationSentence, notificationsChanged, notificationTarget, notificationWhen,
} from "@/lib/notifications";
import { ResourceDetailDrawer } from "@/components/browse/ResourceDetailDrawer";
import styles from "./HeaderNotifications.module.css";

const previewSize = 5;

/**
 * Bell in the site header. Shows the unread count, and on open the latest
 * five notifications with "Mark all as read" and a link to the full list.
 */
const pollMs = 10_000;

export function HeaderNotifications({ closeMenu, path }: { closeMenu: () => void; path: string }) {
  const router = useRouter();
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  const [open, setOpen] = useState(false);
  const [count, setCount] = useState<number>();
  const [items, setItems] = useState<Notification[]>();
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState("");
  const [announcement, setAnnouncement] = useState("");
  const [drawer, setDrawer] = useState<string>();
  const [reload, setReload] = useState(0);

  // Unread count: on load, on navigation, on focus, after any change and every few seconds while the page
  // is visible. The same request finds out that a newer sign-in ended this session.
  useEffect(() => {
    let controller: AbortController | undefined;
    function refresh() {
      controller?.abort();
      const signal = (controller = new AbortController()).signal;
      api.unreadCount(signal).then(({ unread_count }) => {
        if (!signal.aborted) setCount(unread_count);
      }).catch(() => {
        // The count is a hint only; the panel reports real failures.
      });
    }
    function load() {
      refresh();
      setReload((value) => value + 1);
    }
    load();
    const timer = window.setInterval(() => { if (document.visibilityState === "visible") refresh(); }, pollMs);
    window.addEventListener(notificationsChanged, load);
    window.addEventListener("focus", load);
    return () => {
      controller?.abort();
      window.clearInterval(timer);
      window.removeEventListener(notificationsChanged, load);
      window.removeEventListener("focus", load);
    };
  }, [path]);

  // Latest notifications, fetched while the panel is open.
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    api.notifications(1, controller.signal).then((page) => {
      if (controller.signal.aborted) return;
      setItems(page.items.slice(0, previewSize));
      setFailure("");
    }).catch((error) => {
      if (!controller.signal.aborted) setFailure(errorMessage(error));
    });
    return () => controller.abort();
  }, [open, reload]);

  const close = useCallback((returnFocus: boolean) => {
    setOpen(false);
    if (returnFocus) trigger.current?.focus();
  }, []);

  // Close on a click or tap outside.
  useEffect(() => {
    if (!open) return;
    function onPointer(event: PointerEvent) {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("pointerdown", onPointer);
    return () => document.removeEventListener("pointerdown", onPointer);
  }, [open]);

  async function markAllRead() {
    setPending(true);
    setFailure("");
    try {
      await api.readAllNotifications();
      setCount(0);
      setItems((current) => current?.map((item) => ({ ...item, is_read: true })));
      setAnnouncement("All notifications marked as read.");
      window.dispatchEvent(new Event(notificationsChanged));
    } catch (error) {
      setFailure(errorMessage(error));
    } finally {
      setPending(false);
    }
  }

  async function openItem(item: Notification) {
    const target = notificationTarget(item);
    if (!item.is_read) {
      setItems((current) => current?.map((row) => row.id === item.id ? { ...row, is_read: true } : row));
      setCount((value) => value ? value - 1 : value);
      try {
        await api.readNotification(item.id);
        window.dispatchEvent(new Event(notificationsChanged));
      } catch (error) {
        setFailure(errorMessage(error));
      }
    }
    if (!target) return;
    close(false);
    closeMenu();
    if (target.kind === "resource") setDrawer(target.id);
    else router.push(target.href);
  }

  return (
    <div ref={root} className={styles.root} onKeyDown={(event) => {
      if (event.key !== "Escape" || !open) return;
      event.preventDefault();
      event.stopPropagation();
      close(true);
    }}>
      <button ref={trigger} type="button" className={styles.trigger} data-explain="header.notifications" aria-expanded={open} aria-controls={panelId}
        onClick={() => setOpen((value) => !value)}>
        <svg className={styles.bell} viewBox="0 0 24 24" aria-hidden="true">
          <path d="M6 16.5V11a6 6 0 1 1 12 0v5.5l1.5 2H4.5z" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
          <path d="M10 20.5a2.2 2.2 0 0 0 4 0" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
        </svg>
        <span className="srOnly">Notifications{count ? `, ${count} unread` : ""}</span>
        {count ? <span className={styles.count} aria-hidden="true">{count > 99 ? "99+" : count}</span> : null}
      </button>
      <div id={panelId} className={styles.panel} data-explain="header.notifPanel" hidden={!open} role="region" aria-label="Latest notifications">
        <div className={styles.head}>
          <p className={styles.title}>Notifications</p>
          <button type="button" className={styles.textButton} data-explain="inbox.markAll" onClick={() => void markAllRead()}
            disabled={pending || !count}>Mark all as read</button>
        </div>
        {failure ? <p role="alert" className={styles.error} data-explain="header.notifError">{failure}</p> : null}
        {!items && !failure ? <p className={styles.empty}>Loading notifications…</p> : null}
        {items && !items.length ? <p className={styles.empty} data-explain="header.notifEmpty">You are all caught up. New activity on your uploads and followed courses shows here.</p> : null}
        {items?.length ? (
          <ul className={styles.list}>
            {items.map((item) => {
              const sentence = notificationSentence(item);
              const meta = notificationMeta(item);
              return (
              <li key={item.id}>
                <button type="button" className={styles.row} data-explain="inbox.row" data-unread={!item.is_read || undefined}
                  onClick={() => void openItem(item)}>
                  <span className={styles.dot} data-explain="inbox.unreadDot" aria-hidden="true" />
                  <span className={styles.rowText}>
                    <span className={styles.rowTitle}>
                      {!item.is_read ? <span className="srOnly">Unread: </span> : null}
                      {sentence.before}<b>{sentence.title}</b>{sentence.after}
                    </span>
                    {meta ? <span className={styles.rowSub} data-explain="inbox.meta">{meta}</span> : null}
                  </span>
                  <time className={styles.rowDate} data-explain="inbox.when" dateTime={item.created_at}>{notificationWhen(item.created_at)}</time>
                </button>
              </li>
              );
            })}
          </ul>
        ) : null}
        <Link className={styles.seeAll} data-explain="header.seeAll" href="/notifications" onClick={() => { close(false); closeMenu(); }}>
          See all notifications
        </Link>
        <span className="srOnly" role="status">{announcement}</span>
      </div>
      {drawer ? <ResourceDetailDrawer id={drawer} onClose={() => setDrawer(undefined)} /> : null}
    </div>
  );
}
