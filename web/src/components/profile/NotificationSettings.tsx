"use client";

import { useEffect, useState } from "react";
import { api, errorMessage } from "@/lib/api";
import formStyles from "@/components/ui/form.module.css";
import styles from "./ProfileTabs.module.css";

export function NotificationSettings() {
  const [enabled, setEnabled] = useState<boolean>();
  const [saved, setSaved] = useState(false);
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    api.notificationPreferences(controller.signal).then(({ email_enabled }) => {
      if (!controller.signal.aborted) setEnabled(email_enabled);
    }).catch((error) => {
      if (!controller.signal.aborted) setFailure(errorMessage(error));
    });
    return () => controller.abort();
  }, []);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (enabled === undefined) return;
    setPending(true);
    setFailure("");
    setSaved(false);
    try {
      setEnabled((await api.saveNotificationPreferences({ email_enabled: enabled })).email_enabled);
      setSaved(true);
    } catch (error) {
      setFailure(errorMessage(error));
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={submit} className={styles.settings}>
      <h3>Notification preferences</h3>
      {enabled === undefined && !failure ? <p role="status">Loading preferences…</p> : null}
      {enabled !== undefined ? <div className={formStyles.actions}>
        <label><input type="checkbox" checked={enabled} disabled={pending}
          onChange={(event) => { setEnabled(event.target.checked); setSaved(false); }} /> Email notifications</label>
        <button type="submit" disabled={pending} className={`${formStyles.button} ${formStyles.secondary}`}>Save preferences</button>
      </div> : null}
      {failure ? <p role="alert" className={formStyles.error}>{failure}</p> : null}
      {saved ? <p role="status">Preferences saved.</p> : null}
    </form>
  );
}
