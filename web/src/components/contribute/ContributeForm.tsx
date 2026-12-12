"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { api, ApiError, errorMessage, sessionUser } from "@/lib/api";
import { listCatalogue } from "@/lib/catalogue";
import { shortCampusName } from "@/lib/campus";
import { courseShort } from "@/lib/courseLabel";
import { useSchoolCourses } from "@/lib/useSchoolCourses";
import { MAX_TAGS, splitTags, tagProblem } from "@/lib/tags";
import type {
  Campus, Contribution, Instructor, Offering, Option, Profile, Quota, School, Term, Upload,
} from "@/lib/api-types";
import { statusLabels, termLabel } from "@/lib/archive";
import { ContributionUpload, finalizeContribution, pendingContributionKey, type PendingContribution } from "@/lib/contribution";
import {
  ACCEPTED_FILE_TYPES, FILE_HINT, MAX_UPLOAD_BYTES, MAX_UPLOAD_FILES, formatBytes, validateMaterialUrl, validateUploadFiles,
} from "@/lib/validation";
import { Card, PageFrame, StatusDot, surface } from "@/components/surface/Surface";
import { Icon } from "@/components/ui/Icon";
import { Skeleton } from "@/components/ui/Skeleton";
import { CatalogueRequestForm } from "./CatalogueRequestForm";
import { CourseCombobox } from "./CourseCombobox";
import { FormField, describedBy } from "./FormField";
import { StatusTracker, resourceTone } from "./StatusTracker";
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
const seasonOrder: Record<string, number> = { spring: 1, summer: 2, fall: 3, autumn: 3, winter: 4 };
type Options = {
  campuses: Campus[]; schools: School[]; terms: Term[];
  types: Option[]; tags: Option[];
};

/** Latest term with an offering for the course, never the unknown term. */
function latestTerm(items: Offering[]) {
  const known = items.filter((item) => item.term_id && item.term_year);
  known.sort((a, b) => (b.term_year ?? 0) - (a.term_year ?? 0) ||
    (seasonOrder[(b.term_season ?? "").toLowerCase()] ?? 0) - (seasonOrder[(a.term_season ?? "").toLowerCase()] ?? 0));
  return known[0]?.term_id ?? "";
}

function instructorsFor(items: Offering[], term: string) {
  return Array.from(new Set(items.filter((item) => (item.term_id ?? unknown) === term).map((item) => item.instructor_id ?? unknown)));
}

/** School and campus from the profile, used for a new upload. */
function homeValues(profile: Profile | undefined, schools: School[]): Values {
  const school = profile?.school_id ?? profile?.locked_school_id ?? "";
  const campus = schools.find((item) => item.id === school)?.campus_id ?? profile?.campus_id ?? "";
  return { ...initialValues, school: campus ? school : "", campus };
}

export function ContributeForm({ editId }: { editId?: string }) {
  const [values, setValues] = useState(initialValues);
  const [titleEdited, setTitleEdited] = useState(false);
  const [editing, setEditing] = useState<Contribution>();
  const [profile, setProfile] = useState<Profile>();
  const [picking, setPicking] = useState(false);
  const [followed, setFollowed] = useState<Set<string>>(new Set());
  const [programme, setProgramme] = useState<Set<string>>(new Set());
  const [recent, setRecent] = useState<{ items?: Upload[]; error?: string }>();
  const [source, setSource] = useState<Source>("file");
  const [files, setFiles] = useState<File[]>([]);
  const [url, setUrl] = useState("");
  const [tags, setTags] = useState<string[]>([]);
  const [customTags, setCustomTags] = useState<string[]>([]);
  const [tagText, setTagText] = useState("");
  const [tagError, setTagError] = useState("");
  const creatingTags = useRef(false);
  const [rights, setRights] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [catalogue, setCatalogue] = useState<Options>();
  const [offerings, setOfferings] = useState<{ course: string; items: Offering[] }>();
  const [instructors, setInstructors] = useState<{ school: string; items: Instructor[]; error?: string }>();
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
      listCatalogue("terms", {}, signal), listCatalogue("resource-types", {}, signal), listCatalogue("tags", {}, signal), api.quota(signal),
      editId ? api.manage(editId, signal) : undefined,
      api.profile(signal).catch(() => undefined),
    ]).then(async ([campuses, schools, terms, types, tags, quota, resource, me]) => {
      if (resource) {
        if (resource.status !== "draft" && resource.status !== "changes_requested") throw new ApiError(409, "invalid_state");
        const offering = resource.offering_id
          ? (await listCatalogue("offerings", {}, signal)).find((item) => item.id === resource.offering_id)
          : undefined;
        const course = offering ? await api.course(offering.course_id, signal) : undefined;
        if (signal.aborted) return;
        setEditing(resource);
        // Edit mode keeps the saved values; the profile never overrides them.
        setValues({
          campus: schools.find((item) => item.id === course?.school_id)?.campus_id ?? "",
          school: course?.school_id ?? "", courseCode: course?.id ?? "",
          term: offering ? offering.term_id ?? unknown : "",
          instructor: offering ? offering.instructor_id ?? unknown : "",
          title: resource.title ?? "", notes: resource.description ?? "", type: resource.resource_type_id ?? "",
        });
        setTitleEdited(Boolean(resource.title));
        setSource(resource.current_revision?.content_kind === "link" ? "url" : "file");
        setUrl(resource.current_revision?.link_url ?? "");
        setTags(resource.tags.map((tag) => tag.id));
      } else {
        setValues(homeValues(me, schools));
      }
      setProfile(me);
      setCatalogue({ campuses, schools, terms, types, tags });
      setQuota(quota);
      if (me?.programme_id) {
        listCatalogue("courses", { programme_id: me.programme_id }, signal)
          .then((items) => setProgramme(new Set(items.map((item) => item.id)))).catch(() => undefined);
      }
    }).catch((error) => {
      if (!signal.aborted) setLoadError(errorMessage(error));
    });
    // Followed courses are listed first in the course picker.
    (async () => {
      const ids = new Set<string>();
      for (let page = 1; page <= 20; page += 1) {
        const { items, pagination } = await api.courseFollows(page, signal);
        items.forEach((item) => ids.add(item.course_id));
        if (!pagination.has_more) break;
      }
      if (!signal.aborted) setFollowed(ids);
    })().catch(() => undefined);
    api.uploads(1, signal).then(({ items }) => setRecent({ items: items.slice(0, 5) })).catch((error) => {
      if (!signal.aborted) setRecent({ error: errorMessage(error) });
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
      .then((items) => {
        if (controller.signal.aborted) return;
        setOfferings({ course, items });
        // Fill term and instructor only when they are still empty.
        setValues((current) => {
          if (current.courseCode !== course || current.term) return current;
          const term = latestTerm(items);
          if (!term) return current;
          const people = instructorsFor(items, term);
          upload.current = null;
          return { ...current, term, instructor: people.length === 1 ? people[0] : "" };
        });
      }).catch(() => undefined); // Past offerings only pre-fill the term and instructor.
    return () => controller.abort();
  }, [values.courseCode]);

  useEffect(() => {
    const school = values.school;
    if (!school) return;
    const controller = new AbortController();
    listCatalogue("instructors", { school_id: school }, controller.signal)
      .then((items) => { if (!controller.signal.aborted) setInstructors({ school, items }); })
      .catch((error) => {
        if (!controller.signal.aborted) setInstructors({ school, items: [], error: errorMessage(error) });
      });
    return () => controller.abort();
  }, [values.school]);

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
  const termOptions = [
    ...[...(catalogue?.terms ?? [])].sort((a, b) => b.year - a.year ||
      (seasonOrder[b.season.toLowerCase()] ?? 0) - (seasonOrder[a.season.toLowerCase()] ?? 0))
      .map((term) => ({ id: term.id, name: termLabel(term.season, term.year) })),
    { id: unknown, name: "I don't know" },
  ];
  // People who taught this course before come first, then everyone else in the school.
  const taught = new Set(courseOfferings.map((item) => item.instructor_id));
  const schoolInstructors = instructors?.school === values.school ? instructors : undefined;
  const people = [...(schoolInstructors?.items ?? [])].sort((a, b) =>
    Number(taught.has(b.id)) - Number(taught.has(a.id)) || a.name.localeCompare(b.name));
  for (const item of courseOfferings) {
    if (item.instructor_id && item.instructor_name && !people.some((person) => person.id === item.instructor_id)
      && item.instructor_id === values.instructor) people.push({ id: item.instructor_id, name: item.instructor_name });
  }
  const instructorOptions = [...people.map(({ id, name }) => ({ id, name })), { id: unknown, name: "Not listed or I don't know" }];

  const courseList = useSchoolCourses(values.school, values.courseCode);
  const schoolCourses = courseList.courses.filter((item) => item.school_id === values.school);
  const selectedCourse = schoolCourses.find((item) => item.id === values.courseCode);
  const selectedType = catalogue?.types.find((item) => item.id === values.type);
  const selectedTerm = catalogue?.terms.find((item) => item.id === values.term);
  const suggestedTitle = selectedCourse
    ? `${courseShort(selectedCourse)}${selectedType ? ` ${selectedType.name}` : ""}${selectedTerm ? `, ${termLabel(selectedTerm.season, selectedTerm.year)}` : ""}`
    : "";
  const title = titleEdited ? values.title : suggestedTitle;

  // Schools this student may upload to: null means any school. A verified school email
  // domain locks the school (plus any approved school change); built-in administrators
  // and moderators are not locked. The API enforces the same rule (403 school_locked).
  const staff = profile?.roles?.some((role) => role === "administrator" || role === "moderator") ?? false;
  const allowed = profile?.locked_school_id && !staff
    ? Array.from(new Set([profile.locked_school_id, ...(profile.approved_school_ids ?? [])]))
    : null;
  const canChange = allowed === null || allowed.length > 1;
  const schoolChoices = (catalogue?.schools ?? []).filter((item) => !allowed || allowed.includes(item.id) || item.id === values.school);
  const campusChoices = (catalogue?.campuses ?? []).filter((item) => schoolChoices.some((school) => school.campus_id === item.id));
  const showPicker = (picking && canChange) || !values.school;
  const school = catalogue?.schools.find((item) => item.id === values.school);
  const campus = catalogue?.campuses.find((item) => item.id === (school?.campus_id ?? values.campus));

  function addTags(raw: string) {
    const names = splitTags(raw);
    if (!names.length) return;
    let checked = tags;
    let custom = customTags;
    let problem = "";
    for (const name of names) {
      const bad = tagProblem(name);
      if (bad) { problem = `“${name}”: ${bad}`; continue; }
      const existing = catalogue?.tags.find((tag) => tag.name.toLowerCase() === name);
      if (existing ? checked.includes(existing.id) : custom.includes(name)) continue;
      if (checked.length + custom.length >= MAX_TAGS) { problem = "Up to five tags in total."; break; }
      if (existing) checked = [...checked, existing.id];
      else custom = [...custom, name];
    }
    upload.current = null;
    setTags(checked);
    setCustomTags(custom);
    setTagError(problem);
  }

  function update(key: keyof Values, value: string) {
    upload.current = null;
    if (key === "title") setTitleEdited(true);
    setValues((current) => {
      const next = {
        ...current,
        ...(key === "campus" ? { school: "" } : {}),
        ...(key === "campus" || key === "school" ? { courseCode: "" } : {}),
        ...(key === "campus" || key === "school" || key === "courseCode" ? { term: "" } : {}),
        ...(["campus", "school", "courseCode"].includes(key) ? { instructor: "" } : {}),
        [key]: value,
      };
      if (key === "term" && value && !next.instructor) {
        const people = instructorsFor(courseOfferings, value);
        if (people.length === 1) next.instructor = people[0];
      }
      return next;
    });
    if (["campus", "school", "courseCode"].includes(key)) {
      setOfferings(undefined);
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
  const unfinished = editing?.status === "draft" && existingFiles.some((file) => !file.upload_completed_at);
  const keepFiles = source === "file" && files.length === 0 && editing?.status === "draft" &&
    existingFiles.length > 0 && existingFiles.every((file) => Boolean(file.upload_completed_at));

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!catalogue || uploadController.current || creatingTags.current || job) return;
    const nextErrors: Record<string, string> = {};
    const cleanTitle = title.trim();
    const course = schoolCourses.find((item) => item.id === values.courseCode);
    const type = catalogue.types.find((item) => item.id === values.type);
    if (!values.campus) nextErrors.campus = "Choose a campus.";
    if (!values.school) nextErrors.school = "Choose a school.";
    if (!course) nextErrors.courseCode = "Choose a course.";
    if (!values.term) nextErrors.term = "Choose a term.";
    if (!values.instructor) nextErrors.instructor = "Choose an instructor, or pick Not listed.";
    if (!type) nextErrors.type = "Choose a material type.";
    if (cleanTitle.length < 5 || cleanTitle.length > 120) nextErrors.title = "Use a title between 5 and 120 characters.";
    if (values.notes.trim().length > 10000) nextErrors.notes = "Use up to 10,000 characters.";
    if (tags.length + customTags.length > MAX_TAGS) nextErrors.tags = "Choose up to five tags.";
    const sourceError = source === "file" ? keepFiles ? undefined : validateUploadFiles(files) : validateMaterialUrl(url);
    if (sourceError) nextErrors[source] = sourceError;
    if (!rights) nextErrors.rights = "Confirm that you hold the sharing rights for this material.";
    setErrors(nextErrors);
    setFailure("");
    if (Object.keys(nextErrors).length || !type || !course) {
      if (nextErrors.campus || nextErrors.school) setPicking(true);
      const first = Object.keys(nextErrors)[0];
      window.requestAnimationFrame(() => document.getElementById(first === "tags" ? "tags-0" : first)?.focus());
      return;
    }
    const term = catalogue.terms.find((item) => item.id === values.term);
    let tagIds = tags;
    if (!upload.current && customTags.length) {
      // New tags are created (or matched to existing ones) only when the form is sent.
      // The flag blocks a second submit while the tags are being created.
      creatingTags.current = true;
      setUploading(true);
      try {
        const created = await Promise.all(customTags.map((name) => api.createTag(name)));
        tagIds = [...new Set([...tags, ...created.map((tag) => tag.id)])];
      } catch (error) {
        setFailure(errorMessage(error));
        setUploading(false);
        return;
      } finally {
        creatingTags.current = false;
      }
    }
    upload.current ??= new ContributionUpload(
      { title: cleanTitle, description: values.notes.trim(), tag_ids: tagIds, resource_type_id: type.id,
        offering: {
          course_id: course.id,
          ...(values.term === unknown ? {} : { term_id: values.term }),
          ...(values.instructor === unknown ? {} : { instructor_id: values.instructor }),
        } },
      { content_kind: source === "file" ? "files" : "link", link_url: source === "url" ? url.trim() : undefined, confirm_sharing_rights: rights },
      source === "file" ? files : [],
      { course: `${courseShort(course)} / ${termLabel(term?.season, term?.year)}`, type: type.name,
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
      setValues(homeValues(profile, catalogue?.schools ?? []));
      setTitleEdited(false);
      setPicking(false);
      setSource("file");
      setFiles([]);
      setUrl("");
      setTags([]);
      setCustomTags([]);
      setTagText("");
      setTagError("");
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

  const ready = Boolean(catalogue && quota);

  const side = (
    <div className={styles.side}>
      <Card icon="shield" title="Before you upload" sub="Every file is scanned and reviewed" index={1} as="aside" id="upload-rules" explain="contribute.rules">
        {quota ? (
          <p className={styles.quota} data-explain="contribute.quota" role="status">
            <span className={styles.quotaNumber}>{quota.remaining_today}</span>
            <span>of {quota.daily_limit} uploads left today</span>
          </p>
        ) : null}
        <ul className={`${surface.rows} ${styles.rules}`}>
          <li><b>Pick the course.</b> Add the term and instructor if you know them.</li>
          <li><b>Share only what you may share.</b> No live exam papers or paid material.</li>
          <li><b>Common formats.</b> PDF, DOCX, PPTX, XLSX, JPG, PNG or ZIP, up to {MAX_UPLOAD_FILES} files of {formatBytes(MAX_UPLOAD_BYTES)} each, or a public link.</li>
          <li><b>Review takes a little while.</b> Files are scanned, checked for duplicates and read by a moderator.</li>
        </ul>
      </Card>
      <Card icon="clock" title="Your recent submissions" sub="Latest five" index={2} as="aside" id="upload-recent" explain="contribute.recent"
        actions={<Link className={surface.link} data-explain="contribute.recentAll" href="/profile?tab=uploads">All uploads</Link>}>
        {!recent ? <Skeleton label="Loading your uploads…" variant="lines" count={3} /> : null}
        {recent?.error ? <p className={surface.error} data-explain="contribute.loadError" role="alert">{recent.error}</p> : null}
        {recent?.items?.length === 0 ? <p className={surface.muted} data-explain="contribute.recentEmpty">Nothing yet. Your first upload will show here.</p> : null}
        {recent?.items?.length ? (
          <ul className={`${surface.rows} ${styles.recent}`}>
            {recent.items.map((item) => (
              <li key={item.id} data-explain="contribute.recentRow">
                <span className={styles.recentCode}>{courseShort({ code: item.course_code, title: item.course_title })}</span>
                <span className={styles.recentTitle}>{item.title ?? "Untitled draft"}</span>
                <StatusDot explain="contribute.recentStatus" tone={resourceTone(item.status)}>{statusLabels[item.status]}</StatusDot>
              </li>
            ))}
          </ul>
        ) : null}
      </Card>
      <StatusTracker />
    </div>
  );

  if (job) {
    return (
      <PageFrame>
        <div className={styles.columns}>
          <div className={styles.mainColumn}>
            <Card icon="check" level={1} index={0} id="submission-status" explain="contribute.receipt"
              title={receipt ? "Your file is queued for review" : "Finalizing your submission"}
              sub={receipt ? "Submission received" : "Draft saved"}>
              {receipt ? <p className={surface.note}>Reference <span className={surface.mono} data-explain="contribute.reference">{receipt.reference}</span>. Check your profile for updates after the scan and moderator review.</p> : null}
              {progress ? <p className={surface.muted} data-explain="contribute.progress" role="status">{progress}</p> : null}
              {failure ? <p className={surface.error} data-explain="contribute.failure" role="alert">{failure}</p> : null}
              <dl className={styles.receiptGrid} data-explain="contribute.summary">
                <div><dt>Resource</dt><dd>{job.metadata.title}</dd></div>
                <div><dt>Course</dt><dd>{job.course}</dd></div>
                <div><dt>Source</dt><dd>{job.source}</dd></div>
                <div><dt>Material type</dt><dd>{job.type}</dd></div>
              </dl>
              <div className={styles.buttons}>
                {failure ? <>
                  <button type="button" className={surface.primary} data-explain="contribute.retry"
                    onClick={() => { setFailure(""); setRetry((count) => count + 1); }}>Retry submission</button>
                  <button type="button" className={surface.secondary} data-explain="contribute.backToForm" onClick={resetForm}>Back to form</button>
                </> : null}
                {receipt && editId ? <Link className={surface.secondary} data-explain="contribute.backToUploads" href="/profile?tab=uploads">Back to my uploads</Link> : null}
                {receipt && !editId ? <button type="button" className={surface.secondary} data-explain="contribute.another" onClick={resetForm}>Submit another file</button> : null}
              </div>
            </Card>
            <StatusTracker key={receipt?.reference ?? job.id} resourceId={job.id} initial={receipt?.resource} />
          </div>
          <div className={styles.side}>
            <Card icon="clock" title="Your recent submissions" sub="Latest five" index={1} as="aside" id="upload-recent" explain="contribute.recent"
              actions={<Link className={surface.link} data-explain="contribute.recentAll" href="/profile?tab=uploads">All uploads</Link>}>
              {recent?.items?.length ? (
                <ul className={`${surface.rows} ${styles.recent}`}>
                  {recent.items.map((item) => (
                    <li key={item.id} data-explain="contribute.recentRow">
                      <span className={styles.recentCode}>{courseShort({ code: item.course_code, title: item.course_title })}</span>
                      <span className={styles.recentTitle}>{item.title ?? "Untitled draft"}</span>
                      <StatusDot explain="contribute.recentStatus" tone={resourceTone(item.status)}>{statusLabels[item.status]}</StatusDot>
                    </li>
                  ))}
                </ul>
              ) : <p className={surface.muted} data-explain="contribute.recentEmpty">Your uploads appear here once they are saved.</p>}
            </Card>
          </div>
        </div>
      </PageFrame>
    );
  }

  function select({ id, label, items, placeholder, explain }: {
    id: keyof Values; label: string; items: Option[]; placeholder: string;
    /** Key of the focus mode text in lib/explain. */
    explain: string;
  }) {
    return (
      <FormField id={id} label={label} required error={errors[id]} explain={explain}>
        <select id={id} className={surface.select} value={values[id]} onChange={(event) => update(id, event.target.value)} required
          aria-invalid={Boolean(errors[id])} aria-describedby={describedBy(id, undefined, errors[id])}>
          <option value="">{placeholder}</option>
          {items.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
      </FormField>
    );
  }

  return (
    <PageFrame>
      <div className={styles.columns}>
        <div className={styles.mainColumn}>
          <form className={styles.form} onSubmit={handleSubmit} noValidate aria-labelledby="upload-form-title">
            <Card icon="upload" level={1} index={0} id="upload-form" as="div" explain="contribute.form"
              title={editId ? "Edit material" : "Upload material"}
              sub={editId ? "Update the details and resubmit for review." : "Share a past paper, lab manual, notes or slides with your batch."}>
              {!ready ? (loadError ? <p className={surface.error} data-explain="contribute.loadError" role="alert">{loadError}</p>
                : <Skeleton label="Loading catalogue and upload quota…" variant="lines" count={4} />) : null}
              {editing?.last_review_reason ? (
                <p className={styles.feedback} data-explain="contribute.feedback"><b>Reviewer feedback.</b> {editing.last_review_reason}</p>
              ) : null}
              <fieldset className={styles.fields} disabled={uploading || !ready}>
                <div className={styles.where}>
                  {!showPicker && school ? (
                    <p className={styles.whereLine} data-explain="contribute.where">
                      <Icon name="home" size={16} />
                      <span>Uploading to <b>{[school.abbreviation, campus?.name ? shortCampusName(campus.name) : ""].filter(Boolean).join(" · ")}</b></span>
                      {canChange ? <button type="button" className={surface.link} data-explain="contribute.change" onClick={() => setPicking(true)}
                        aria-label={`Change school, currently ${school.abbreviation}`}>Change</button>
                        : <span className={surface.muted} data-explain="contribute.locked">Locked to your school email domain</span>}
                    </p>
                  ) : ready ? (
                    <div className={styles.pair}>
                      {select({ id: "campus", label: "Campus", items: campusChoices.map((item) => ({ id: item.id, name: shortCampusName(item.name) })),
                        placeholder: "Choose a campus", explain: "contribute.campus" })}
                      {select({ id: "school", label: "School", items: schoolChoices.filter((item) => item.campus_id === values.campus)
                        .map((item) => ({ id: item.id, name: item.abbreviation })), placeholder: "Choose a school", explain: "contribute.school" })}
                      {picking && values.school ? (
                        <button type="button" className={`${surface.link} ${styles.pairDone}`} data-explain="contribute.pickDone" onClick={() => setPicking(false)}>Done</button>
                      ) : null}
                    </div>
                  ) : null}
                </div>

                <div className={styles.grid}>
                  <FormField id="courseCode" label="Course" required className={styles.full} error={errors.courseCode} explain="contribute.course"
                    hint={followed.size || programme.size ? "Courses you follow and your programme's courses are listed first." : undefined}>
                    <CourseCombobox id="courseCode" courses={schoolCourses} value={values.courseCode} followed={followed}
                      programme={programme} invalid={Boolean(errors.courseCode)} disabled={!values.school || courseList.loading}
                      placeholder={courseList.loading ? "Loading courses…" : undefined}
                      describedBy={describedBy("courseCode", followed.size || programme.size, errors.courseCode)}
                      onChange={(id) => update("courseCode", id)} />
                  </FormField>
                  {courseList.error ? <p className={`${surface.error} ${styles.full}`} data-explain="contribute.loadError" role="alert">{courseList.error}</p> : null}
                  {select({ id: "type", label: "Material type", items: catalogue?.types ?? [], placeholder: "Choose a material type", explain: "contribute.type" })}
                  {select({ id: "term", label: "Term", items: termOptions, placeholder: "Choose a term", explain: "contribute.term" })}
                  {select({ id: "instructor", label: "Instructor", items: values.school ? instructorOptions : [],
                    placeholder: !values.school ? "Pick a school first" : schoolInstructors ? "Choose an instructor" : "Loading instructors…",
                    explain: "contribute.instructor" })}
                  {schoolInstructors?.error ? <p className={`${surface.error} ${styles.full}`} data-explain="contribute.loadError" role="alert">{schoolInstructors.error}</p> : null}
                  {values.instructor === unknown
                    ? <p className={`${surface.muted} ${styles.full}`} data-explain="contribute.instructorNote">You can still upload. To get the instructor added to the list, send a request at the bottom of this page.</p> : null}
                  <FormField id="title" label="Title" required className={styles.full} error={errors.title} explain="contribute.title"
                    hint={!titleEdited && suggestedTitle ? "Suggested from the course, type and term. Edit it if you like." : undefined}>
                    <input id="title" className={surface.input} placeholder="CS-212 Final exam, Fall 2026" value={title}
                      onChange={(event) => update("title", event.target.value)} required maxLength={120}
                      aria-invalid={Boolean(errors.title)}
                      aria-describedby={describedBy("title", !titleEdited && suggestedTitle, errors.title)} />
                  </FormField>
                  <FormField id="notes" label="Notes" className={styles.full} error={errors.notes} explain="contribute.notes">
                    <textarea id="notes" className={surface.textarea} placeholder="What does this cover? Any chapters or topics worth calling out?"
                      value={values.notes} maxLength={10000} onChange={(event) => update("notes", event.target.value)}
                      aria-describedby={describedBy("notes", undefined, errors.notes)} />
                  </FormField>
                  {catalogue ? (
                    <fieldset className={`${styles.full} ${styles.tags}`} data-explain="contribute.tags" aria-describedby={describedBy("tags", true, errors.tags)}>
                      <legend className={surface.label}>Tags</legend>
                      <div className={styles.tagList}>
                        {catalogue.tags.map((tag, index) => {
                          const checked = tags.includes(tag.id);
                          return (
                            <label key={tag.id} className={styles.check} data-explain="contribute.tag">
                              <input id={`tags-${index}`} type="checkbox" checked={checked}
                                disabled={!checked && tags.length + customTags.length >= MAX_TAGS}
                                onChange={(event) => {
                                  upload.current = null;
                                  setTags((current) => event.target.checked ? [...current, tag.id] : current.filter((item) => item !== tag.id));
                                }} />
                              <span>{tag.name}</span>
                            </label>
                          );
                        })}
                      </div>
                      {customTags.length ? (
                        <ul className={styles.customTags} data-explain="contribute.newTags" aria-label="Your new tags">
                          {customTags.map((name) => (
                            <li key={name}>
                              {name}
                              <button type="button" className={styles.tagRemove} data-explain="contribute.tagRemove" aria-label={`Remove tag ${name}`}
                                onClick={() => { upload.current = null; setCustomTags((current) => current.filter((item) => item !== name)); }}>
                                <svg width="10" height="10" viewBox="0 0 24 24" aria-hidden="true">
                                  <path d="M6 6l12 12M18 6 6 18" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" />
                                </svg>
                              </button>
                            </li>
                          ))}
                        </ul>
                      ) : null}
                      <input id="tags-new" className={`${surface.input} ${styles.tagInput}`} data-explain="contribute.tagInput" type="text" autoComplete="off"
                        aria-label="Add a tag" placeholder="Add a tag" maxLength={60} value={tagText}
                        disabled={tags.length + customTags.length >= MAX_TAGS}
                        aria-describedby={tagError ? "tags-new-error" : "tags-hint"} aria-invalid={tagError ? true : undefined}
                        onChange={(event) => {
                          const value = event.target.value;
                          if (value.includes(",")) {
                            const parts = value.split(",");
                            addTags(parts.slice(0, -1).join(","));
                            setTagText(parts[parts.length - 1]);
                          } else {
                            setTagText(value);
                            setTagError("");
                          }
                        }}
                        onKeyDown={(event) => {
                          if (event.key === "Enter") {
                            event.preventDefault();
                            addTags(tagText);
                            setTagText("");
                          }
                        }}
                        onBlur={() => { if (tagText.trim()) { addTags(tagText); setTagText(""); } }} />
                      {tagError ? <p className={styles.error} data-explain="contribute.fieldError" id="tags-new-error">{tagError}</p> : null}
                      <p className={styles.hint} id="tags-hint">Choose up to five, or add your own (Enter or comma adds it).</p>
                      {errors.tags ? <p className={styles.error} data-explain="contribute.fieldError" id="tags-error">{errors.tags}</p> : null}
                    </fieldset>
                  ) : null}
                </div>

                <div className={styles.sourceHead} data-explain="contribute.source">
                  <span className={surface.label} id="source-label">Material</span>
                  <div className={styles.switcher} role="group" aria-labelledby="source-label">
                    {(["file", "url"] as const).map((item) => (
                      <button key={item} type="button" className={styles.switchButton} data-explain={item === "file" ? "contribute.sourceFile" : "contribute.sourceLink"} aria-pressed={source === item}
                        onClick={() => { if (source !== item) upload.current = null; setSource(item); }}>
                        {item === "file" ? "Upload files" : "Share a link"}
                      </button>
                    ))}
                  </div>
                </div>
                {source === "file" ? (
                  <div className={styles.fileField}>
                    <span className={surface.srOnly} id="file-label">{existingFiles.length ? "Replacement files" : "Files"}</span>
                    {existingFiles.length ? <p className={surface.muted} data-explain="contribute.currentFiles">
                      {unfinished ? "These files did not finish uploading: " : "Current files: "}
                      {existingFiles.map((file) => file.original_name).join(", ")}.
                      {unfinished ? " Choose them again, then submit." : editing?.status === "draft" ? " You can keep these files or choose replacements." : " Choose files for the new revision."}
                    </p> : null}
                    <div className={`${styles.dropzone} ${dragging ? styles.dragging : ""}`} data-explain="contribute.dropzone"
                      onDragOver={(event) => { event.preventDefault(); if (!uploading) setDragging(true); }}
                      onDragLeave={() => setDragging(false)}
                      onDrop={(event) => { event.preventDefault(); setDragging(false); if (ready) chooseFiles(Array.from(event.dataTransfer.files)); }}>
                      <input id="file" className={styles.fileInput} type="file" accept={ACCEPTED_FILE_TYPES} multiple required={!keepFiles}
                        onChange={(event) => chooseFiles(Array.from(event.target.files ?? []))} aria-invalid={Boolean(errors.file)}
                        aria-labelledby="file-label file-drop-title"
                        aria-describedby={describedBy("file", FILE_HINT, errors.file)} />
                      <label className={styles.dropLabel} htmlFor="file">
                        <span className={styles.dropIcon} aria-hidden="true"><Icon name="upload" size={18} /></span>
                        <span className={styles.dropTitle} id="file-drop-title">
                          {files.length ? files.map((file) => `${file.name} (${formatBytes(file.size)})`).join(", ") : "Choose files or drop them here"}
                        </span>
                        <span className={styles.hint} id="file-hint">{FILE_HINT} Up to five files. Duplicates are rejected by SHA-256 hash.</span>
                      </label>
                    </div>
                    {errors.file ? <p className={styles.error} data-explain="contribute.fieldError" id="file-error">{errors.file}</p> : null}
                  </div>
                ) : (
                  <FormField id="url" label="Material link" required explain="contribute.link" hint="Use a public link. Drive folders and private links are not accepted." error={errors.url}>
                    <input id="url" className={surface.input} type="url" inputMode="url" placeholder="https://drive.google.com/file/..." required
                      value={url} maxLength={4096} onChange={(event) => { upload.current = null; setUrl(event.target.value); }}
                      aria-invalid={Boolean(errors.url)} aria-describedby={describedBy("url", true, errors.url)} />
                  </FormField>
                )}
                <div className={styles.rights} data-explain="contribute.rights">
                  <label className={styles.check}>
                    <input id="rights" type="checkbox" checked={rights} required aria-invalid={Boolean(errors.rights)}
                      aria-describedby={errors.rights ? "rights-error" : undefined}
                      onChange={(event) => { upload.current = null; setRights(event.target.checked); }} />
                    <span>I have permission to share this material and it is not a live exam paper.</span>
                  </label>
                  {errors.rights ? <p className={styles.error} data-explain="contribute.fieldError" id="rights-error">{errors.rights}</p> : null}
                </div>
              </fieldset>
              {progress ? <p className={surface.muted} data-explain="contribute.progress" role="status">{progress}</p> : null}
              {failure ? <p className={surface.error} data-explain="contribute.failure" role="alert">{failure}</p> : null}
              <div className={styles.footer}>
                <p className={surface.muted} data-explain="contribute.footer">
                  {quota ? `${quota.remaining_today} of ${quota.daily_limit} uploads left today. ` : ""}Reviewed before publication.
                </p>
                <button className={surface.primary} type="submit" data-explain={editing?.first_submitted_at ? "contribute.resubmit" : "contribute.submit"}
                  disabled={!ready || uploading || (!editing?.first_submitted_at && quota?.remaining_today === 0)}>
                  {editing?.first_submitted_at ? "Resubmit for review" : "Submit for review"}
                </button>
              </div>
            </Card>
          </form>
          <CatalogueRequestForm />
        </div>
        {side}
      </div>
    </PageFrame>
  );
}
