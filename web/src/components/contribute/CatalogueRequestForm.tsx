"use client";

import { useId, useState } from "react";
import { api, errorMessage } from "@/lib/api";
import { catalogueProposal } from "@/lib/student";
import { surface } from "@/components/surface/Surface";
import { FormField as Field } from "./FormField";
import styles from "./ContributeForm.module.css";

type RequestKind = "course" | "instructor";

export function CatalogueRequestForm({ initialName = "" }: { initialName?: string }) {
  const id = useId();
  const [kind, setKind] = useState<RequestKind>("course");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const body = catalogueProposal(kind, String(data.get("name")), String(data.get("code") ?? ""), String(data.get("details")));
    if (!body.proposed_name) {
      setError("Enter a name.");
      return;
    }
    setPending(true);
    setError("");
    setSaved(false);
    try {
      await api.createCatalogueRequest(body);
      form.reset();
      setSaved(true);
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      setPending(false);
    }
  }

  return (
    <details className={styles.card} data-explain="request.form">
      <summary data-explain="request.summary">Missing a course or instructor? Request it</summary>
      <form onSubmit={submit}>
        <fieldset disabled={pending}>
          <div className={styles.grid}>
            <Field id={`${id}-kind`} label="What is missing?" explain="request.kind">
              <select id={`${id}-kind`} className={surface.select} value={kind}
                onChange={(event) => { setKind(event.target.value as RequestKind); setSaved(false); }}>
                <option value="course">Course</option>
                <option value="instructor">Instructor</option>
              </select>
            </Field>
            <Field id={`${id}-name`} label={kind === "course" ? "Course title" : "Instructor name"} required explain="request.name">
              <input key={kind} id={`${id}-name`} className={surface.input} name="name"
                defaultValue={kind === "course" ? initialName : ""} required maxLength={200} />
            </Field>
            {kind === "course" ? <Field id={`${id}-code`} label="Course code" explain="request.code">
              <input id={`${id}-code`} className={surface.input} name="code"
                maxLength={80} pattern="[A-Za-z0-9][A-Za-z0-9\s\-]*" />
            </Field> : null}
            <Field id={`${id}-details`} label="Details" className={styles.full} explain="request.details">
              <textarea id={`${id}-details`} className={surface.textarea} name="details"
                maxLength={10000} />
            </Field>
          </div>
        </fieldset>
        {error ? <p role="alert" className={surface.error} data-explain="request.error">{error}</p> : null}
        {saved ? <p role="status" className={surface.muted} data-explain="request.saved">Request submitted. Track its status in Profile.</p> : null}
        <button type="submit" disabled={pending} className={surface.primary} data-explain="request.send">Send request</button>
      </form>
    </details>
  );
}
