"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { api, ApiError, errorMessage, sessionUser } from "@/lib/api";
import { listCatalogue } from "@/lib/catalogue";
import type { Campus, Contribution, Course, Instructor, Offering, Option, Quota, School, Term } from "@/lib/api-types";
import { termLabel } from "@/lib/archive";
import { ContributionUpload, finalizeContribution, pendingContributionKey, type PendingContribution } from "@/lib/contribution";
import {
  ACCEPTED_FILE_TYPES, FILE_HINT, MAX_UPLOAD_BYTES, formatBytes, validateMaterialUrl, validateUploadFiles,
} from "@/lib/validation";
import { Badge } from "@/components/ui/Badge";
import { Field, fieldDescribedBy } from "@/components/ui/Field";
import formStyles from "@/components/ui/form.module.css";
import { Skeleton } from "@/components/ui/Skeleton";
import { CatalogueRequestForm } from "./CatalogueRequestForm";
import { StatusTracker } from "./StatusTracker";
import styles from "./ContributeForm.module.css";

type Source = "file" | "url";
type Values = {
  campus: string; school: string; courseCode: string; term: string;
  instructor: string; title: string; type: string; notes: string;
};
const initialValues: Values = {
  campus: "", school: "", courseCode: "", term: "", instructor: "", title: "", type: "", notes: "",
};
const unknown = "unknown";
type Options = {
  campuses: Campus[]; schools: School[]; courses: Course[]; terms: Term[];
  instructors: Instructor[]; types: Option[]; tags: Option[];
};

export function ContributeForm({ editId }: { editId?: string }) {
  const [values, setValues] = useState(initialValues);
  const [editing, setEditing] = useState<Contribution>();
  const [source, setSource] = useState<Source>("file");
  const [files, setFiles] = useState<File[]>([]);
  const [url, setUrl] = useState("");
  const [tags, setTags] = useState<string[]>([]);
  const [rights, setRights] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [catalogue, setCatalogue] = useState<Options>();
  const [offerings, setOfferings] = useState<{ course: string; items: Offering[] }>();
  const [offeringError, setOfferingError] = useState("");
  const [quota, setQuota] = useState<Quota>();
  const [loadError, setLoadError] = useState("");
  const [progress, setProgress] = useState("");
  const [failure, setFailure] = useState("");
  const [uploading, setUploading] = useState(false);
  const [job, setJob] = useState<PendingContribution>();
  const [receipt, setReceipt] = useState<{ reference: string; resource: Contribution }>();
  const [retry, setRetry] = useState(0);
  const upload = useRef<ContributionUpload | null>(null);
  const uploadController = useRef<AbortController | null>(null);
  const user = sessionUser();
  const jobKey = user ? pendingContributionKey(user) + (editId ? `.${editId}` : "") : "";

  useEffect(() => () => uploadController.current?.abort(), []);

  useEffect(() => {
    const controller = new AbortController();
    const signal = controller.signal;
    Promise.all([
      listCatalogue("campuses", {}, signal), listCatalogue("schools", {}, signal),
      listCatalogue("courses", {}, signal), listCatalogue("terms", {}, signal),
      listCatalogue("instructors", {}, signal), listCatalogue("resource-types", {}, signal),
      listCatalogue("tags", {}, signal), api.quota(signal),
      editId ? api.manage(editId, signal) : undefined,
    ]).then(async ([campuses, schools, courses, terms, instructors, types, tags, quota, resource]) => {
      if (resource) {
        if (resource.status !== "draft" && resource.status !== "changes_requested") throw new ApiError(409, "invalid_state");
        const offering = resource.offering_id
          ? (await listCatalogue("offerings", {}, signal)).find((item) => item.id === resource.offering_id)
          : undefined;
        if (signal.aborted) return;
        const course = courses.find((item) => item.id === offering?.course_id);
        setEditing(resource);
        setValues({
          campus: schools.find((item) => item.id === course?.school_id)?.campus_id ?? "",
          school: course?.school_id ?? "", courseCode: course?.id ?? "",
          term: offering ? offering.term_id ?? unknown : "",
          instructor: offering ? offering.instructor_id ?? unknown : "",
          title: resource.title ?? "", notes: resource.description ?? "", type: resource.resource_type_id ?? "",
        });
        setSource(resource.current_revision?.content_kind === "link" ? "url" : "file");
        setUrl(resource.current_revision?.link_url ?? "");
        setTags(resource.tags.map((tag) => tag.id));
      }
      setCatalogue({ campuses, schools, courses, terms, instructors, types, tags });
      setQuota(quota);
    }).catch((error) => {
      if (!signal.aborted) setLoadError(errorMessage(error));
    });
    return () => controller.abort();
  }, [editId]);

  useEffect(() => {
    if (!jobKey) return;
    const pending = sessionStorage.getItem(jobKey);
    if (pending) setJob(JSON.parse(pending) as PendingContribution);
  }, [jobKey]);

  useEffect(() => {
    const course = values.courseCode;
    if (!course) return;
    const controller = new AbortController();
    listCatalogue("offerings", { course_id: course }, controller.signal)
      .then((items) => setOfferings({ course, items })).catch((error) => {
        if (!controller.signal.aborted) setOfferingError(errorMessage(error));
      });
    return () => controller.abort();
  }, [values.courseCode]);

  useEffect(() => {
    if (!job || !jobKey) return;
    const controller = new AbortController();
    finalizeContribution(job, controller.signal, setProgress).then((result) => {
      if (controller.signal.aborted) return;
      sessionStorage.removeItem(jobKey);
      setReceipt({ reference: result.submission_id, resource: result.resource });
      setProgress("");
      window.requestAnimationFrame(() => {
        document.getElementById("submission-status")?.scrollIntoView({ block: "start" });
      });
    }).catch((error) => {
      if (controller.signal.aborted) return;
      setFailure(errorMessage(error));
      setProgress("");
    });
    return () => controller.abort();
  }, [job, jobKey, retry]);

  const courseOfferings = offerings?.course === values.courseCode ? offerings.items : [];
  const termOptions = Array.from(new Set(courseOfferings.map((item) => item.term_id ?? unknown)));
  const instructorOptions = Array.from(new Set(courseOfferings
    .filter((item) => (item.term_id ?? unknown) === values.term).map((item) => item.instructor_id ?? unknown)));

  function update(key: keyof Values, value: string) {
    upload.current = null;
    setValues((current) => ({
      ...current,
      ...(key === "campus" ? { school: "" } : {}),
      ...(key === "campus" || key === "school" ? { courseCode: "" } : {}),
      ...(key === "campus" || key === "school" || key === "courseCode" ? { term: "" } : {}),
      ...(["campus", "school", "courseCode", "term"].includes(key) ? { instructor: "" } : {}),
      [key]: value,
    }));
    if (["campus", "school", "courseCode"].includes(key)) {
      setOfferings(undefined);
      setOfferingError("");
    }
    setErrors((current) => ({ ...current, [key]: "" }));
  }

  function chooseFiles(next: File[]) {
    if (uploading) return;
    upload.current = null;
    setFiles(next);
    setErrors((current) => ({ ...current, file: next.length ? validateUploadFiles(next) ?? "" : "" }));
  }

  const existingFiles = editing?.current_revision?.files ?? [];
  const keepFiles = source === "file" && files.length === 0 && editing?.status === "draft" &&
    existingFiles.length > 0 && existingFiles.every((file) => Boolean(file.upload_completed_at));

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!catalogue || uploadController.current || job) return;
    const nextErrors: Record<string, string> = {};
    const title = values.title.trim();
    const course = catalogue.courses.find((course) => course.id === values.courseCode && course.school_id === values.school);
    const offering = courseOfferings.find((item) =>
      (item.term_id ?? unknown) === values.term && (item.instructor_id ?? unknown) === values.instructor);
    const type = catalogue.types.find((item) => item.id === values.type);
    if (!values.campus) nextErrors.campus = "Choose a campus.";
    if (!values.school) nextErrors.school = "Choose a school.";
    if (!course) nextErrors.courseCode = "Choose a course.";
    if (!values.term) nextErrors.term = "Choose a term.";
    if (!offering) nextErrors.instructor = "Choose an available instructor for this course and term.";
    if (title.length < 5 || title.length > 120) nextErrors.title = "Use a title between 5 and 120 characters.";
    if (!type) nextErrors.type = "Choose a material type.";
    if (values.notes.trim().length > 10000) nextErrors.notes = "Use up to 10,000 characters.";
    if (tags.length > 5) nextErrors.tags = "Choose up to five tags.";
    const sourceError = source === "file" ? keepFiles ? undefined : validateUploadFiles(files) : validateMaterialUrl(url);
    if (sourceError) nextErrors[source] = sourceError;
    if (!rights) nextErrors.rights = "Confirm that you hold the sharing rights for this material.";
    setErrors(nextErrors);
    setFailure("");
    if (Object.keys(nextErrors).length || !offering || !type || !course) {
      document.getElementById(Object.keys(nextErrors)[0])?.focus();
      return;
    }
    const term = catalogue.terms.find((item) => item.id === offering.term_id);
    upload.current ??= new ContributionUpload(
      { title, description: values.notes.trim(), tag_ids: tags, offering_id: offering.id, resource_type_id: type.id },
      { content_kind: source === "file" ? "files" : "link", link_url: source === "url" ? url.trim() : undefined, confirm_sharing_rights: rights },
      source === "file" ? files : [],
      { course: `${course.code} / ${termLabel(term?.season, term?.year)}`, type: type.name,
        source: source === "file" ? (keepFiles ? existingFiles : files).map((file) => "name" in file ? file.name : file.original_name).join(", ") : url.trim() },
      editing ? { id: editing.id, keepRevision: keepFiles ? editing.current_revision?.id : undefined } : undefined,
    );
    const controller = new AbortController();
    uploadController.current = controller;
    setUploading(true);
    try {
      const next = await upload.current.sendFiles(controller.signal, setProgress);
      if (controller.signal.aborted) return;
      if (jobKey) sessionStorage.setItem(jobKey, JSON.stringify(next));
      setJob(next);
    } catch (error) {
      if (controller.signal.aborted) return;
      setFailure(errorMessage(error));
      setProgress("");
    } finally {
      uploadController.current = null;
      if (!controller.signal.aborted) setUploading(false);
    }
  }

  function resetForm() {
    if (jobKey) sessionStorage.removeItem(jobKey);
    if (!editId) {
      setValues(initialValues);
      setSource("file");
      setFiles([]);
      setUrl("");
      setTags([]);
      setRights(false);
    }
    setErrors({});
    setReceipt(undefined);
    setJob(undefined);
    setFailure("");
    setProgress("");
    upload.current = null;
    setQuota(undefined);
    setLoadError("");
    api.quota().then(setQuota).catch((error) => setLoadError(errorMessage(error)));
  }

  if (job) {
    return (
      <section className={styles.receipt} id="submission-status" aria-labelledby="receipt-title">
        <Badge tone="blue">{receipt ? "Submission received" : "Draft saved"}</Badge>
        <h2 id="receipt-title">{receipt ? "Your file is queued for review." : "Finalizing your submission."}</h2>
        {receipt ? <p className={styles.receiptLead}>Reference <strong>{receipt.reference}</strong>. Check your profile for updates after the scan and moderator review.</p> : null}
        {progress ? <p className={styles.receiptLead} role="status">{progress}</p> : null}
        {failure ? <p className={formStyles.error} role="alert">{failure}</p> : null}
        <dl className={styles.receiptGrid}>
          <div><dt>Resource</dt><dd>{job.metadata.title}</dd></div>
          <div><dt>Course</dt><dd>{job.course}</dd></div>
          <div><dt>Source</dt><dd>{job.source}</dd></div>
          <div><dt>Material type</dt><dd>{job.type}</dd></div>
        </dl>
        {failure ? <div className={formStyles.actions}>
          <button type="button" className={`${formStyles.button} ${formStyles.primary}`}
            onClick={() => { setFailure(""); setRetry((count) => count + 1); }}>Retry submission</button>
          <button type="button" className={`${formStyles.button} ${formStyles.secondary}`}
            onClick={resetForm}>Back to form</button>
        </div> : null}
        {receipt && editId ? <Link className={`${formStyles.button} ${formStyles.secondary}`}
          href="/profile?tab=uploads">Back to my uploads</Link> : null}
        {receipt && !editId ? <button type="button" className={`${formStyles.button} ${formStyles.secondary}`}
          onClick={resetForm}>Submit another file</button> : null}
        <StatusTracker key={receipt?.reference ?? job.id} resourceId={job.id} initial={receipt?.resource} />
      </section>
    );
  }

  function options(id: keyof Values, label: string, items: Option[], placeholder: string) {
    return (
      <Field id={id} label={label} required error={errors[id]}>
        <select id={id} className={formStyles.select} value={values[id]} onChange={(event) => update(id, event.target.value)} required
          aria-invalid={Boolean(errors[id])} aria-describedby={fieldDescribedBy(id, undefined, errors[id])}>
          <option value="">{placeholder}</option>
          {items.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
      </Field>
    );
  }

  const ready = Boolean(catalogue && quota);
  return (
    <>
      <form className={styles.card} onSubmit={handleSubmit} noValidate>
        <div className={styles.cardHead}>
          <div><p className={styles.eyebrow}>Submission</p><h2>{editId ? "Edit material details" : "Material details"}</h2></div>
          <p className={styles.cardNote}>Fields marked * are required. Files are reviewed before publication.</p>
        </div>
        {!ready ? (loadError ? <p className={formStyles.error} role="alert">{loadError}</p>
          : <Skeleton label="Loading catalogue and upload quota…" variant="lines" count={4} />) : null}
        {editing?.last_review_reason ? <p>Reviewer feedback: {editing.last_review_reason}</p> : null}
        {quota ? <p role="status">{quota.remaining_today} of {quota.daily_limit} uploads remaining today.</p> : null}
        <fieldset className={formStyles.busyFields} disabled={uploading || !ready}>
          <div className={styles.grid}>
            {options("campus", "Campus", catalogue?.campuses ?? [], "Choose a campus")}
            {options("school", "School", (catalogue?.schools ?? []).filter((item) => item.campus_id === values.campus)
              .map((item) => ({ id: item.id, name: item.abbreviation })), "Choose a school")}
            {options("courseCode", "Course code", (catalogue?.courses ?? []).filter((item) => item.school_id === values.school)
              .map((item) => ({ id: item.id, name: `${item.code} / ${item.title}` })), "Choose a course")}
            {options("term", "Semester or term", termOptions.map((id) => {
              const term = catalogue?.terms.find((item) => item.id === id);
              return { id, name: termLabel(term?.season, term?.year) };
            }), values.courseCode && !offerings && !offeringError ? "Loading terms…" : "Choose a term")}
            {options("instructor", "Instructor", instructorOptions.map((id) => ({
              id, name: catalogue?.instructors.find((item) => item.id === id)?.name ?? "Unknown instructor",
            })), "Choose an instructor")}
            {options("type", "Material type", catalogue?.types ?? [], "Choose a material type")}
            {offeringError ? <p className={formStyles.error} role="alert">{offeringError}</p> : null}
            {values.courseCode && offerings?.course === values.courseCode && !courseOfferings.length
              ? <p className={formStyles.feedback}>This course has no available offerings.</p> : null}
            <Field id="title" label="Resource title" required className={styles.full} error={errors.title}>
              <input id="title" className={formStyles.input} placeholder="Operating Systems final exam, Fall 2026" value={values.title} onChange={(event) => update("title", event.target.value)} required
                maxLength={120} aria-invalid={Boolean(errors.title)} aria-describedby={fieldDescribedBy("title", undefined, errors.title)} />
            </Field>
            <Field id="notes" label="Notes or tags" className={styles.full} error={errors.notes}>
              <textarea id="notes" className={formStyles.textarea} placeholder="What does this cover? Any chapters or topics worth calling out?" value={values.notes} maxLength={10000}
                onChange={(event) => update("notes", event.target.value)} aria-describedby={fieldDescribedBy("notes", undefined, errors.notes)} />
            </Field>
            {catalogue?.tags.length ? <Field id="tags" label="Tags" hint="Choose up to five." className={styles.full} error={errors.tags}>
              <select id="tags" className={formStyles.select} multiple value={tags} onChange={(event) => {
                upload.current = null;
                setTags(Array.from(event.target.selectedOptions, (option) => option.value));
              }} aria-describedby={fieldDescribedBy("tags", true, errors.tags)}>
                {catalogue.tags.map((tag) => <option key={tag.id} value={tag.id}>{tag.name}</option>)}
              </select>
            </Field> : null}
          </div>
          <fieldset className={styles.source}>
            <legend className={styles.legend}>Source</legend>
            <div className={styles.switcher}>
              {(["file", "url"] as const).map((item) => (
                <button key={item} type="button" className={styles.switchButton} aria-pressed={source === item}
                  onClick={() => { if (source !== item) upload.current = null; setSource(item); }}>
                  {item === "file" ? "Upload file" : "Submit URL"}
                </button>
              ))}
            </div>
          </fieldset>
          {source === "file" ? (
            <div className={styles.fileField}>
              <span className={styles.fileLabel} id="file-label">{existingFiles.length ? "Replacement files" : "File"}</span>
              {existingFiles.length ? <p className={formStyles.feedback}>
                Current files: {existingFiles.map((file) => file.original_name).join(", ")}.
                {keepFiles ? " You can keep these files or choose replacements." : " Choose files for the new revision."}
              </p> : null}
              <div className={`${styles.dropzone} ${dragging ? styles.dragging : ""}`}
                onDragOver={(event) => { event.preventDefault(); if (!uploading) setDragging(true); }}
                onDragLeave={() => setDragging(false)}
                onDrop={(event) => { event.preventDefault(); setDragging(false); if (ready) chooseFiles(Array.from(event.dataTransfer.files)); }}>
                <input id="file" className={styles.fileInput} type="file" accept={ACCEPTED_FILE_TYPES} multiple required={!keepFiles}
                  onChange={(event) => chooseFiles(Array.from(event.target.files ?? []))} aria-invalid={Boolean(errors.file)}
                  aria-labelledby="file-label file-drop-title"
                  aria-describedby={fieldDescribedBy("file", FILE_HINT, errors.file)} />
                <label className={styles.dropLabel} htmlFor="file">
                  <span className={styles.dropTitle} id="file-drop-title">
                    {files.length ? files.map((file) => `${file.name} (${formatBytes(file.size)})`).join(", ") : "Choose a file or drag it here"}
                  </span>
                  <span className={styles.dropHint} id="file-hint">{FILE_HINT} Up to five files. Duplicate files are rejected by SHA-256 hash.</span>
                </label>
              </div>
              {errors.file ? <p className={styles.error} id="file-error">{errors.file}</p> : null}
            </div>
          ) : (
            <Field id="url" label="Material URL" required hint="Use a public link. Drive folders and private links are not accepted." error={errors.url}>
              <input id="url" className={formStyles.input} type="url" inputMode="url" placeholder="https://drive.google.com/file/..." required
                value={url} maxLength={4096} onChange={(event) => { upload.current = null; setUrl(event.target.value); }}
                aria-invalid={Boolean(errors.url)} aria-describedby={fieldDescribedBy("url", true, errors.url)} />
            </Field>
          )}
          <div className={styles.rights}>
            <label className={styles.check}>
              <input id="rights" type="checkbox" checked={rights} required aria-invalid={Boolean(errors.rights)}
                aria-describedby={errors.rights ? "rights-error" : undefined}
                onChange={(event) => { upload.current = null; setRights(event.target.checked); }} />
              <span>I confirm that I have permission to share this material and that it does not contain a live exam paper.</span>
            </label>
            {errors.rights ? <p className={styles.error} id="rights-error">{errors.rights}</p> : null}
          </div>
        </fieldset>
        {progress ? <p className={formStyles.feedback} role="status">{progress}</p> : null}
        {failure ? <p className={formStyles.error} role="alert">{failure}</p> : null}
        <div className={styles.footer}>
          <p className={styles.footerNote}>Uploads are limited to {formatBytes(MAX_UPLOAD_BYTES)} per file.</p>
          <button className={`${formStyles.button} ${formStyles.primary}`} type="submit"
            disabled={!ready || uploading || (!editing?.first_submitted_at && quota?.remaining_today === 0)}>{editing?.first_submitted_at ? "Resubmit for review" : "Submit for review"}</button>
        </div>
      </form>
      <CatalogueRequestForm />
      <StatusTracker />
    </>
  );
}
