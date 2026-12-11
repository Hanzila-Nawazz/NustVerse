"use client";

import { useState } from "react";
import { filterOptions, studentProfile } from "@/lib/archive";
import { Badge } from "@/components/ui/Badge";
import { Field, fieldDescribedBy } from "@/components/ui/Field";
import formStyles from "@/components/ui/form.module.css";
import styles from "./ProfileForm.module.css";

type ProfileValues = {
  fullName: string;
  cmsId: string;
  batch: string;
  campus: string;
  school: string;
  department: string;
};

const initialValues: ProfileValues = {
  fullName: studentProfile.fullName,
  cmsId: studentProfile.cmsId,
  batch: studentProfile.batch,
  campus: studentProfile.campus,
  school: studentProfile.school,
  department: studentProfile.department,
};

export function ProfileForm() {
  const [values, setValues] = useState<ProfileValues>(initialValues);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saved, setSaved] = useState(false);

  function update<K extends keyof ProfileValues>(
    key: K,
    value: ProfileValues[K],
  ) {
    setValues((current) => ({ ...current, [key]: value }));
    setSaved(false);
    setErrors((current) => {
      if (!current[key]) return current;
      const next = { ...current };
      delete next[key];
      return next;
    });
  }

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const nextErrors: Record<string, string> = {};

    if (values.fullName.trim().length < 2) {
      nextErrors.fullName = "Enter your full name.";
    }

    if (!/^\d{5,6}$/.test(values.cmsId.trim())) {
      nextErrors.cmsId = "Enter the 6-digit CMS ID from your student card.";
    }

    if (!/^[A-Z]{2,5}-\d{2}[A-Z]$/.test(values.batch.trim().toUpperCase())) {
      nextErrors.batch = "Use the batch format from your programme, for example BESE-15A.";
    }

    if (!values.department.trim()) {
      nextErrors.department = "Enter your department.";
    }

    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) {
      const id = Object.keys(nextErrors)[0];
      window.requestAnimationFrame(() => {
        document.getElementById(id)?.focus();
      });
      return;
    }

    setSaved(true);
  }

  return (
    <section className={styles.card} aria-labelledby="profile-card-title">
      <div className={styles.banner}>
        <div>
          <p className={styles.bannerTitle}>Complete your academic details</p>
          <p>
            Your NUST email is verified. Finish the remaining details to unlock
            uploads, bookmarks, and helpful votes.
          </p>
        </div>
        <Badge tone="success">Email verified</Badge>
      </div>

      <div className={styles.head}>
        <div>
          <p className={styles.eyebrow}>Academic profile</p>
          <h2 id="profile-card-title">Student details</h2>
        </div>
        <p className={styles.headNote}>
          These details appear on uploads and keep bookmarks tied to your batch.
        </p>
      </div>

      <form className={styles.form} onSubmit={handleSubmit} noValidate>
        <div className={styles.grid}>
          <Field
            id="fullName"
            label="Full name"
            required
            error={errors.fullName}
          >
            <input
              id="fullName"
              className={formStyles.input}
              type="text"
              name="fullName"
              autoComplete="name"
              value={values.fullName}
              onChange={(event) => update("fullName", event.target.value)}
              aria-invalid={Boolean(errors.fullName)}
              aria-describedby={fieldDescribedBy(
                "fullName",
                undefined,
                errors.fullName,
              )}
            />
          </Field>

          <Field id="profile-email" label="Verified NUST email">
            <div className={styles.emailRow}>
              <input
                id="profile-email"
                className={formStyles.input}
                type="email"
                value={studentProfile.email}
                readOnly
                aria-describedby="profile-email-hint"
              />
              <Badge tone="success">Verified</Badge>
            </div>
            <p className={styles.hiddenHint} id="profile-email-hint">
              This address is locked to your verified NUST account.
            </p>
          </Field>

          <Field
            id="cmsId"
            label="CMS ID"
            required
            hint="The 6-digit ID printed on your student card."
            error={errors.cmsId}
          >
            <input
              id="cmsId"
              className={formStyles.input}
              type="text"
              name="cmsId"
              inputMode="numeric"
              pattern="[0-9]*"
              value={values.cmsId}
              onChange={(event) => update("cmsId", event.target.value)}
              aria-invalid={Boolean(errors.cmsId)}
              aria-describedby={fieldDescribedBy(
                "cmsId",
                "The 6-digit ID printed on your student card.",
                errors.cmsId,
              )}
            />
          </Field>

          <Field
            id="batch"
            label="Batch"
            required
            hint="For example BESE-15A or BBA-14B."
            error={errors.batch}
          >
            <input
              id="batch"
              className={formStyles.input}
              type="text"
              name="batch"
              placeholder="BESE-15A"
              value={values.batch}
              onChange={(event) =>
                update("batch", event.target.value.toUpperCase())
              }
              aria-invalid={Boolean(errors.batch)}
              aria-describedby={fieldDescribedBy(
                "batch",
                "For example BESE-15A or BBA-14B.",
                errors.batch,
              )}
            />
          </Field>

          <Field id="profile-campus" label="Campus" required>
            <select
              id="profile-campus"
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

          <Field id="profile-school" label="School" required>
            <select
              id="profile-school"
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
            id="department"
            label="Department"
            required
            className={styles.full}
            error={errors.department}
          >
            <input
              id="department"
              className={formStyles.input}
              type="text"
              name="department"
              placeholder="Computer Science"
              value={values.department}
              onChange={(event) => update("department", event.target.value)}
              aria-invalid={Boolean(errors.department)}
              aria-describedby={fieldDescribedBy(
                "department",
                undefined,
                errors.department,
              )}
            />
          </Field>
        </div>

        <div className={styles.footer}>
          <p className={styles.status} role="status">
            {saved ? "Profile saved." : ""}
          </p>
          <button
            className={`${formStyles.button} ${formStyles.primary}`}
            type="submit"
          >
            Save profile
          </button>
        </div>
      </form>
    </section>
  );
}
