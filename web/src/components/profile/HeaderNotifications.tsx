"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { api, errorMessage } from "@/lib/api";
import { notificationsChanged } from "@/lib/notifications";
import { Badge } from "@/components/ui/Badge";
import formStyles from "@/components/ui/form.module.css";
import styles from "./HeaderNotifications.module.css";

export function HeaderNotifications({ closeMenu, path }: { closeMenu: () => void; path: string }) {
  const details = useRef<HTMLDetailsElement>(null);
  const [count, setCount] = useState<number>();
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState("");
  const [announcement, setAnnouncement] = useState("");

  useEffect(() => {
    let controller: AbortController | undefined;
    function load() {
      controller?.abort();
      const signal = (controller = new AbortController()).signal;
      api.unreadCount(signal).then(({ unread_count }) => {
        if (!signal.aborted) {
          setCount(unread_count);
          setFailure("");
        }
      }).catch((error) => {
        if (!signal.aborted) setFailure(errorMessage(error));
      });
    }
    load();
    window.addEventListener(notificationsChanged, load);
    window.addEventListener("focus", load);
    return () => {
      controller?.abort();
      window.removeEventListener(notificationsChanged, load);
      window.removeEventListener("focus", load);
    };
  }, [path]);

  async function markAllRead() {
    setPending(true);
    setFailure("");
    try {
      await api.readAllNotifications();
      setCount(0);
      setAnnouncement("All notifications marked as read.");
      window.dispatchEvent(new Event(notificationsChanged));
    } catch (error) {
      setFailure(errorMessage(error));
    } finally {
      setPending(false);
    }
  }

  return (
    <details ref={details} className={styles.details} onKeyDown={(event) => {
      if (event.key !== "Escape" || !details.current?.open) return;
      event.preventDefault();
      event.stopPropagation();
      details.current.open = false;
      details.current.querySelector("summary")?.focus();
    }}>
      <summary className={styles.summary}>
        Notifications {count ? <Badge tone="blue">{count} unread</Badge> : null}
      </summary>
      <div className={styles.panel}>
        <Link href="/profile?tab=notifications#library-title" onClick={() => {
          if (details.current) details.current.open = false;
          closeMenu();
        }}>View notifications</Link>
        <button type="button" className={`${formStyles.button} ${formStyles.secondary} ${formStyles.small}`}
          onClick={() => void markAllRead()} disabled={pending || !count}>Mark all as read</button>
        {failure ? <p role="alert" className={formStyles.error}>{failure}</p> : null}
        <span role="status">{announcement || (count === undefined && !failure ? "Checking unread count…" : "")}</span>
      </div>
    </details>
  );
}
