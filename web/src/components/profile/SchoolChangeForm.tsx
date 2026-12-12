"use client";

import Link from "next/link";
import { useState } from "react";
import { api, errorMessage } from "@/lib/api";
import type { School } from "@/lib/api-types";
import { Field } from "@/components/ui/Field";
import formStyles from "@/components/ui/form.module.css";
import styles from "./ProfileForm.module.css";

export function SchoolChangeForm({ schools, open, className }: {
  schools: School[]; open: boolean;
  /** Replaces the default card look, for use inside another card. */
  className?: string;
}) {
  const [pending, setPending] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const school = String(data.get("school"));
    const reason = String(data.get("reason")).trim();
    if (!reason) {
      setError("Enter a reason for changing schools.");
      return;
    }
    setPending(true);
    setSaved(false);
    setError("");
    try {
      await api.requestSchoolChange(school, reason);
      form.reset();
      setSaved(true);
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      setPending(false);
    }
  }

  if (!schools.length) return null;
  return (
    <details className={className ?? styles.card} data-explain="schoolChange.form" open={open || undefined}>
      <summary data-explain="schoolChange.summary">Request a school change</summary>
      <form className={styles.form} onSubmit={submit}>
        <fieldset className={formStyles.busyFields} disabled={pending}>
          <Field id="requested-school" label="Requested school" required explain="schoolChange.school">
            <select id="requested-school" name="school" className={formStyles.select} required defaultValue="">
              <option value="">Choose a school</option>
              {schools.map((school) => <option key={school.id} value={school.id}>{school.name}</option>)}
            </select>
          </Field>
          <Field id="school-change-reason" label="Reason for change" required explain="schoolChange.reason">
            <textarea id="school-change-reason" name="reason" className={formStyles.textarea} maxLength={2000} required />
          </Field>
        </fieldset>
        {error ? <p role="alert" className={formStyles.error} data-explain="schoolChange.error">{error}</p> : null}
        {saved ? <p role="status" className={formStyles.feedback} data-explain="schoolChange.saved">School change request sent for review. <Link href="/profile?tab=requests">See your requests</Link></p> : null}
        <button type="submit" className={`${formStyles.button} ${formStyles.primary}`} data-explain="schoolChange.send" disabled={pending}>Send request</button>
      </form>
    </details>
  );
}
