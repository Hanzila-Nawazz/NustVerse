"use client";

import { useState } from "react";
import {
  courseCodes,
  filterOptions,
  studentProfile,
} from "@/lib/archive";
import {
  ACCEPTED_FILE_TYPES,
  MAX_UPLOAD_BYTES,
  formatBytes,
  normalizeCourseCode,
  validateCourseCode,
  validateHttpsUrl,
  validateUploadFile,
} from "@/lib/validation";
import { Badge } from "@/components/ui/Badge";
import { Field, fieldDescribedBy } from "@/components/ui/Field";
import formStyles from "@/components/ui/form.module.css";
import { StatusTracker } from "./StatusTracker";
import styles from "./ContributeForm.module.css";

type Source = "file" | "url";

type FormValues = {
  campus: string;
  school: string;
  courseCode: string;
  term: string;
  instructor: string;
  title: string;
  type: string;
  notes: string;
};

const initialValues: FormValues = {
  campus: "H-12 Islamabad",
  school: "SEECS",
  courseCode: "",
  term: "Fall 2026",
  instructor: "",
  title: "",
  type: "Past Paper",
  notes: "",
};

function focusFirstError(errors: Record<string, string>) {
  const id = Object.keys(errors)[0];
  if (!id) return;
  window.requestAnimationFrame(() => {
    document.getElementById(id)?.focus();
  });
}

export function ContributeForm() {
  const [values, setValues] = useState<FormValues>(initialValues);
  const [source, setSource] = useState<Source>("file");
  const [file, setFile] = useState<File | null>(null);
  const [url, setUrl] = useState("");
  const [rights, setRights] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitted, setSubmitted] = useState(false);
  const [reference, setReference] = useState("");

  function update<K extends keyof FormValues>(key: K, value: FormValues[K]) {
    setValues((current) => ({ ...current, [key]: value }));
    setErrors((current) => {
      if (!current[key]) return current;
      const next = { ...current };
      delete next[key];
      return next;
    });
  }

  function chooseFile(nextFile: File | null) {
    setFile(nextFile);
    setErrors((current) => {
      const next = { ...current };
      delete next.file;
      if (nextFile) {
        const fileError = validateUploadFile(nextFile);
        if (fileError) next.file = fileError;
      }
      return next;
    });
  }

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const nextErrors: Record<string, string> = {};

    if (!values.title.trim()) {
      nextErrors.title = "Add a clear title for the resource.";
    }

    const courseError = validateCourseCode(values.courseCode);
    if (courseError) nextErrors.courseCode = courseError;

    if (!values.instructor.trim()) {
      nextErrors.instructor = "Enter the instructor who taught the course.";
    }

    if (source === "file") {
      const fileError = validateUploadFile(file);
      if (fileError) nextErrors.file = fileError;
    } else {
      const urlError = validateHttpsUrl(url);
      if (urlError) nextErrors.url = urlError;
    }

    if (!rights) {
      nextErrors.rights = "Confirm that you hold the sharing rights for this material.";
    }

    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) {
      focusFirstError(nextErrors);
      return;
    }

    setReference(`NV-2026-${Math.floor(1000 + Math.random() * 9000)}`);
    setSubmitted(true);
    window.requestAnimationFrame(() => {
      document.getElementById("submission-status")?.scrollIntoView({
        behavior: "smooth",
        block: "start",
      });
    });
  }

  function resetForm() {
    setValues(initialValues);
    setSource("file");
    setFile(null);
    setUrl("");
    setRights(false);
    setErrors({});
    setSubmitted(false);
    setReference("");
  }

  if (submitted) {
    return (
      <section
        className={styles.receipt}
        id="submission-status"
        aria-labelledby="receipt-title"
      >
        <Badge tone="blue">Submission received</Badge>
        <h2 id="receipt-title">Your file is queued for review.</h2>
        <p className={styles.receiptLead}>
          Reference <strong>{reference}</strong>. We will email{" "}
          {studentProfile.email} after the scan and moderator review finish.
        </p>

        <dl className={styles.receiptGrid}>
          <div>
            <dt>Resource</dt>
            <dd>{values.title}</dd>
          </div>
          <div>
            <dt>Course</dt>
            <dd>
              {normalizeCourseCode(values.courseCode)} / {values.term}
            </dd>
          </div>
          <div>
            <dt>Source</dt>
            <dd>{source === "file" ? file?.name ?? "File upload" : url}</dd>
          </div>
          <div>
            <dt>Material type</dt>
            <dd>{values.type}</dd>
          </div>
        </dl>

        <button
          className={`${formStyles.button} ${formStyles.secondary}`}
          type="button"
          onClick={resetForm}
        >
          Submit another file
        </button>

        <StatusTracker activeStage={0} />
      </section>
    );
  }

  return (
    <>
      <form className={styles.card} onSubmit={handleSubmit} noValidate>
        <div className={styles.cardHead}>
          <div>
            <p className={styles.eyebrow}>Submission</p>
            <h2>Material details</h2>
          </div>
          <p className={styles.cardNote}>
            Fields marked * are required. Files are reviewed before publication.
          </p>
        </div>

        <div className={styles.grid}>
          <Field id="campus" label="Campus" required>
            <select
              id="campus"
              className={formStyles.select}
              value={values.campus}
              onChange={(event) => update("campus", event.target.value)}
            >
              {filterOptions.campus.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </select>
          </Field>

          <Field id="school" label="School" required>
            <select
              id="school"
              className={formStyles.select}
              value={values.school}
              onChange={(event) => update("school", event.target.value)}
            >
              {filterOptions.school.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </select>
          </Field>

          <Field
            id="courseCode"
            label="Course code"
            required
            hint="Use the official code, for example CS-344 or MATH-101."
            error={errors.courseCode}
          >
            <input
              id="courseCode"
              className={formStyles.input}
              type="text"
              name="courseCode"
              list="course-code-options"
              autoComplete="off"
              spellCheck={false}
              placeholder="CS-344"
              value={values.courseCode}
              onChange={(event) => update("courseCode", event.target.value.toUpperCase())}
              aria-invalid={Boolean(errors.courseCode)}
              aria-describedby={fieldDescribedBy(
                "courseCode",
                "Use the official code, for example CS-344 or MATH-101.",
                errors.courseCode,
              )}
            />
            <datalist id="course-code-options">
              {courseCodes.map((code) => (
                <option key={code} value={code} />
              ))}
            </datalist>
          </Field>

          <Field id="term" label="Semester or term" required>
            <select
              id="term"
              className={formStyles.select}
              value={values.term}
              onChange={(event) => update("term", event.target.value)}
            >
              {filterOptions.term.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </select>
          </Field>

          <Field
            id="instructor"
            label="Instructor"
            required
            error={errors.instructor}
          >
            <input
              id="instructor"
              className={formStyles.input}
              type="text"
              name="instructor"
              autoComplete="off"
              placeholder="Dr. Sana Tariq"
              value={values.instructor}
              onChange={(event) => update("instructor", event.target.value)}
              aria-invalid={Boolean(errors.instructor)}
              aria-describedby={fieldDescribedBy(
                "instructor",
                undefined,
                errors.instructor,
              )}
            />
          </Field>

          <Field id="type" label="Material type" required>
            <select
              id="type"
              className={formStyles.select}
              value={values.type}
              onChange={(event) => update("type", event.target.value)}
            >
              {filterOptions.type.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </select>
          </Field>

          <Field
            id="title"
            label="Resource title"
            required
            className={styles.full}
            error={errors.title}
          >
            <input
              id="title"
              className={formStyles.input}
              type="text"
              name="title"
              autoComplete="off"
              placeholder="Operating Systems final exam, Fall 2026"
              value={values.title}
              onChange={(event) => update("title", event.target.value)}
              aria-invalid={Boolean(errors.title)}
              aria-describedby={fieldDescribedBy(
                "title",
                undefined,
                errors.title,
              )}
            />
          </Field>

          <Field
            id="notes"
            label="Notes or tags"
            className={styles.full}
            hint="Optional. Add tags like mids, finals, quiz 2, or lab 7."
          >
            <textarea
              id="notes"
              className={formStyles.textarea}
              name="notes"
              placeholder="What does this cover? Any chapters or topics worth calling out?"
              value={values.notes}
              onChange={(event) => update("notes", event.target.value)}
              aria-describedby="notes-hint"
            />
          </Field>
        </div>

        <fieldset className={styles.source}>
          <legend className={styles.legend}>Source</legend>
          <div className={styles.switcher}>
            <button
              type="button"
              className={styles.switchButton}
              aria-pressed={source === "file"}
              onClick={() => setSource("file")}
            >
              Upload file
            </button>
            <button
              type="button"
              className={styles.switchButton}
              aria-pressed={source === "url"}
              onClick={() => setSource("url")}
            >
              Submit URL
            </button>
          </div>
        </fieldset>

        {source === "file" ? (
          <div className={styles.fileField}>
            <span className={styles.fileLabel}>File</span>
            <div
              className={`${styles.dropzone} ${dragging ? styles.dragging : ""}`}
              onDragEnter={(event) => {
                event.preventDefault();
                setDragging(true);
              }}
              onDragOver={(event) => {
                event.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(event) => {
                event.preventDefault();
                setDragging(false);
                const dropped = event.dataTransfer.files?.[0];
                if (dropped) chooseFile(dropped);
              }}
            >
              <input
                id="file"
                className={styles.fileInput}
                type="file"
                accept={ACCEPTED_FILE_TYPES}
                onChange={(event) => chooseFile(event.target.files?.[0] ?? null)}
                aria-invalid={Boolean(errors.file)}
                aria-describedby={fieldDescribedBy(
                  "file",
                  "PDF, DOCX, PPTX, or ZIP. Maximum 25 MB.",
                  errors.file,
                )}
              />
              <label className={styles.dropLabel} htmlFor="file">
                <span className={styles.dropTitle}>
                  {file
                    ? `${file.name} (${formatBytes(file.size)})`
                    : "Choose a file or drag it here"}
                </span>
                <span className={styles.dropHint} id="file-hint">
                  PDF, DOCX, PPTX, or ZIP. Maximum 25 MB. Duplicate files are
                  rejected by SHA-256 hash.
                </span>
              </label>
            </div>
            {errors.file ? (
              <p className={styles.error} id="file-error">
                {errors.file}
              </p>
            ) : null}
          </div>
        ) : (
          <Field
            id="url"
            label="Material URL"
            required
            hint="Use a public link. Drive folders and private links are not accepted."
            error={errors.url}
          >
            <input
              id="url"
              className={formStyles.input}
              type="url"
              name="url"
              inputMode="url"
              placeholder="https://drive.google.com/file/..."
              value={url}
              onChange={(event) => {
                setUrl(event.target.value);
                setErrors((current) => {
                  if (!current.url) return current;
                  const next = { ...current };
                  delete next.url;
                  return next;
                });
              }}
              aria-invalid={Boolean(errors.url)}
              aria-describedby={fieldDescribedBy(
                "url",
                "Use a public link. Drive folders and private links are not accepted.",
                errors.url,
              )}
            />
          </Field>
        )}

        <div className={styles.rights}>
          <label className={styles.check}>
            <input
              type="checkbox"
              checked={rights}
              onChange={(event) => {
                setRights(event.target.checked);
                setErrors((current) => {
                  if (!current.rights) return current;
                  const next = { ...current };
                  delete next.rights;
                  return next;
                });
              }}
              aria-invalid={Boolean(errors.rights)}
              aria-describedby={errors.rights ? "rights-error" : undefined}
            />
            <span>
              I confirm that I have permission to share this material and that it
              does not contain a live exam paper.
            </span>
          </label>
          {errors.rights ? (
            <p className={styles.error} id="rights-error">
              {errors.rights}
            </p>
          ) : null}
        </div>

        <div className={styles.footer}>
          <p className={styles.footerNote}>
            Uploads are limited to {formatBytes(MAX_UPLOAD_BYTES)} per file.
          </p>
          <button
            className={`${formStyles.button} ${formStyles.primary}`}
            type="submit"
          >
            Submit for review
          </button>
        </div>
      </form>

      <StatusTracker />
    </>
  );
}
