"use client";

import { useId, useState } from "react";
import { api, errorMessage } from "@/lib/api";
import { catalogueProposal } from "@/lib/student";
import { surface } from "@/components/surface/Surface";
import { FormField as Field } from "./FormField";
import styles from "./ContributeForm.module.css";

type RequestKind = "course" | "offering" | "instructor";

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
    if (!body.proposed_name || (kind === "offering" && !String(data.get("details")).trim())) {
      setError("Enter a name and include the course and term for an offering request.");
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
    <details className={styles.card}>
      <summary>Missing a course, offering or instructor? Request it</summary>
      <form onSubmit={submit}>
        <fieldset disabled={pending}>
          <div className={styles.grid}>
            <Field id={`${id}-kind`} label="What is missing?">
              <select id={`${id}-kind`} className={surface.select} value={kind}
                onChange={(event) => { setKind(event.target.value as RequestKind); setSaved(false); }}>
                <option value="course">Course</option>
                <option value="offering">Offering</option>
                <option value="instructor">Instructor</option>
              </select>
            </Field>
            <Field id={`${id}-name`} label={kind === "course" ? "Course title" : "Instructor name"} required>
              <input key={kind} id={`${id}-name`} className={surface.input} name="name"
                defaultValue={kind === "course" ? initialName : ""} required maxLength={200} />
            </Field>
            {kind === "course" ? <Field id={`${id}-code`} label="Course code">
              <input id={`${id}-code`} className={surface.input} name="code"
                maxLength={80} pattern="[A-Za-z0-9][A-Za-z0-9\s\-]*" />
            </Field> : null}
            <Field id={`${id}-details`} label={kind === "offering" ? "Course code and term" : "Details"}
              required={kind === "offering"} className={styles.full}>
              <textarea id={`${id}-details`} className={surface.textarea} name="details"
                required={kind === "offering"} maxLength={kind === "offering" ? 9982 : 10000} />
            </Field>
          </div>
        </fieldset>
        {error ? <p role="alert" className={surface.error}>{error}</p> : null}
        {saved ? <p role="status" className={surface.muted}>Request submitted. Track its status in Profile.</p> : null}
        <button type="submit" disabled={pending} className={surface.primary}>Send request</button>
      </form>
    </details>
  );
}
