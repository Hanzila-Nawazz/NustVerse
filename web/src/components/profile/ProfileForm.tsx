"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { api, ApiError, errorMessage } from "@/lib/api";
import { listCatalogue } from "@/lib/catalogue";
import type { Campus, Profile, Programme, Residence, School } from "@/lib/api-types";
import { clearSignup, signupName } from "@/lib/auth";
import { Badge } from "@/components/ui/Badge";
import { Field, fieldDescribedBy } from "@/components/ui/Field";
import formStyles from "@/components/ui/form.module.css";
import { useSession } from "@/lib/session";
import { useStaffSession } from "@/lib/staffSession";
import { SchoolChangeForm } from "./SchoolChangeForm";
import { ProfileIdentity } from "./ProfileIdentity";
import { useAvatarControls } from "./AvatarControls";
import { Skeleton } from "@/components/ui/Skeleton";
import { ProfileTabs } from "./ProfileTabs";
import styles from "./ProfileForm.module.css";

type Values = { fullName: string; batch: string; campus: string; school: string; programme: string };
type Choices = { campuses: Campus[]; schools: School[]; programmes: Programme[] };

export function ProfileForm({ next, tab }: { next: string; tab?: string }) {
  const [loaded, setLoaded] = useState<{ profile: Profile; choices: Choices }>();
  const [failure, setFailure] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    const signal = controller.signal;
    Promise.all([
      api.profile(signal), listCatalogue("campuses", {}, signal),
      listCatalogue("schools", {}, signal), listCatalogue("programmes", {}, signal),
    ]).then(([profile, campuses, schools, programmes]) => setLoaded({
      profile, choices: { campuses, schools, programmes },
    })).catch((error) => {
      if (!signal.aborted) setFailure(errorMessage(error));
    });
    return () => controller.abort();
  }, []);

  return loaded ? <AcademicProfile {...loaded} next={next} tab={tab} /> : failure ? (
    <p className={formStyles.error} role="alert">{failure}</p>
  ) : (
    <div className={styles.layout}>
      <Skeleton label="Loading your profile…" variant="lines" count={4} className={styles.identitySkeleton} />
      <Skeleton label="" variant="form" count={6} />
    </div>
  );
}

function AcademicProfile({ profile, choices, next, tab }: { profile: Profile; choices: Choices; next: string; tab?: string }) {
  const user = useSession();
  const { refresh: refreshAccount } = useStaffSession();
  const [locked, setLocked] = useState(false);
  const [privacy, setPrivacy] = useState<{ section: string; residence: Residence | ""; showSection: boolean; showResidence: boolean }>({
    section: profile.section ?? "", residence: profile.residence ?? "",
    showSection: profile.show_section, showResidence: profile.show_residence,
  });
  const [current, setCurrent] = useState(profile);
  const [values, setValues] = useState<Values>(() => {
    const schoolId = profile.school_id ?? profile.locked_school_id ?? "";
    return {
      fullName: (!profile.is_profile_complete && signupName(profile.email)) || profile.display_name,
      batch: profile.admission_year?.toString() ?? "",
      campus: profile.campus_id ?? choices.schools.find((school) => school.id === schoolId)?.campus_id ?? "",
      school: schoolId,
      programme: profile.programme_id ?? "",
    };
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saved, setSaved] = useState(false);
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState("");

  const allowed = current.approved_school_ids ?? [];
  const photo = useAvatarControls(current.avatar_url, (updated) => {
    setCurrent((previous) => ({ ...previous, avatar_url: updated.avatar_url ?? null }));
    refreshAccount();
  });
  const schools = choices.schools.filter((school) => !current.locked_school_id ||
    school.id === current.locked_school_id || allowed.includes(school.id));
  const campuses = choices.campuses.filter((campus) => schools.some((school) => school.campus_id === campus.id));
  const programmes = choices.programmes.filter((programme) => programme.school_id === values.school);

  function update(key: keyof Values, value: string) {
    setValues((previous) => ({
      ...previous,
      ...(key === "campus" ? { school: "", programme: "" } : {}),
      ...(key === "school" ? { programme: "" } : {}),
      [key]: value,
    }));
    setSaved(false);
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = values.fullName.trim();
    const admissionYear = Number(values.batch);
    const invalid: Record<string, string> = {};
    if (!name || name.length > 120) invalid.fullName = "Enter your full name (up to 120 characters).";
    if (!/^\d{4}$/.test(values.batch) || admissionYear < 1900) invalid.batch = "Enter your four-digit admission year.";
    if (!programmes.some((programme) => programme.id === values.programme)) invalid.programme = "Choose your programme.";
    setErrors(invalid);
    setFailure("");
    if (Object.keys(invalid).length) {
      document.getElementById(Object.keys(invalid)[0])?.focus();
      return;
    }
    setPending(true);
    setSaved(false);
    try {
      const result = await api.saveProfile({
        display_name: name, programme_id: values.programme,
        admission_year: current.admission_year ?? admissionYear,
        section: privacy.section.trim() || null, residence: privacy.residence || null,
        show_section: privacy.showSection, show_residence: privacy.showResidence,
      });
      setCurrent(result);
      refreshAccount();
      clearSignup();
      setSaved(true);
    } catch (error) {
      if (error instanceof ApiError && error.code === "school_locked_to_email_domain") setLocked(true);
      setFailure(errorMessage(error));
    } finally {
      setPending(false);
    }
  }

  const savedSchool = choices.schools.find((school) => school.id === (current.school_id ?? current.locked_school_id));
  const savedProgramme = choices.programmes.find((programme) => programme.id === current.programme_id);
  const savedCampus = choices.campuses.find((campus) => campus.id === (current.campus_id ?? savedSchool?.campus_id));

  return (
    <div className={styles.layout}>
      <div className={styles.side}>
        <ProfileIdentity
          name={current.display_name || values.fullName}
          email={current.email}
          school={savedSchool?.abbreviation}
          programme={savedProgramme?.name}
          campus={savedCampus?.name}
          batch={current.admission_year}
          complete={current.is_profile_complete}
          publicHref={user && current.is_profile_complete ? `/users/${user}` : undefined}
          photoSrc={photo.src}
          photoBusy={photo.busy}
          photoActions={photo.actions}
        />
      </div>
      <div className={styles.main}>
        {!current.is_profile_complete ? <div className={`${styles.banner} reveal`}>
          <div>
            <p className={styles.bannerTitle}>Complete your academic details</p>
            <p>Your NUST email is verified. Finish the remaining details to unlock uploads, bookmarks, and helpful votes.</p>
          </div>
          <Badge tone="success">Email verified</Badge>
        </div> : null}
        <form className={styles.form} onSubmit={handleSubmit} noValidate>
          <fieldset className={formStyles.busyFields} disabled={pending}>
            <section className={`${styles.card} reveal`} aria-labelledby="profile-card-title" style={{ ["--i" as string]: 1 }}>
              <div className={styles.head}>
                <div><p className={styles.eyebrow}>Academic profile</p><h2 id="profile-card-title">Student details</h2></div>
                <p className={styles.headNote}>These details appear on uploads and keep bookmarks tied to your batch.</p>
              </div>
              <div className={styles.grid}>
                <Field id="fullName" label="Full name" required error={errors.fullName}>
                  <input id="fullName" className={formStyles.input} name="fullName" autoComplete="name" required
                    value={values.fullName} maxLength={120} onChange={(event) => update("fullName", event.target.value)}
                    aria-invalid={Boolean(errors.fullName)} aria-describedby={fieldDescribedBy("fullName", undefined, errors.fullName)} />
                </Field>
                <Field id="profile-email" label="Verified NUST email">
                  <div className={styles.emailRow}>
                    <input id="profile-email" className={formStyles.input} type="email" value={current.email} readOnly
                      aria-describedby="profile-email-hint" />
                    <Badge tone="success">Verified</Badge>
                  </div>
                  <p className={styles.hiddenHint} id="profile-email-hint">This address is locked to your verified NUST account.</p>
                </Field>
                <Field id="batch" label="Batch" required hint="Use your four-digit admission year." error={errors.batch}>
                  <input id="batch" className={formStyles.input} name="batch" inputMode="numeric" maxLength={4} required
                    placeholder="2026" value={values.batch} readOnly={current.admission_year !== undefined}
                    onChange={(event) => update("batch", event.target.value)}
                    aria-invalid={Boolean(errors.batch)} aria-describedby={fieldDescribedBy("batch", true, errors.batch)} />
                </Field>
                <Field id="profile-campus" label="Campus" required>
                  <select id="profile-campus" className={formStyles.select} value={values.campus} onChange={(event) => update("campus", event.target.value)} required>
                    <option value="">Choose a campus</option>
                    {campuses.map((option) => <option key={option.id} value={option.id}>{option.name}</option>)}
                  </select>
                </Field>
                <Field id="profile-school" label="School" required>
                  <select id="profile-school" className={formStyles.select} value={values.school} onChange={(event) => update("school", event.target.value)} required>
                    <option value="">Choose a school</option>
                    {schools.filter((school) => school.campus_id === values.campus).map((school) =>
                      <option key={school.id} value={school.id}>{school.abbreviation}</option>)}
                  </select>
                </Field>
                <Field id="programme" label="Programme" required className={styles.full} error={errors.programme}>
                  <select id="programme" className={formStyles.select} value={values.programme} onChange={(event) => update("programme", event.target.value)} required
                    aria-invalid={Boolean(errors.programme)} aria-describedby={fieldDescribedBy("programme", undefined, errors.programme)}>
                    <option value="">Choose a programme</option>
                    {programmes.map((programme) => <option key={programme.id} value={programme.id}>{programme.name}</option>)}
                  </select>
                </Field>
              </div>
            </section>
            <fieldset className={`${styles.card} ${styles.privacy} reveal`} style={{ ["--i" as string]: 2 }}>
              <legend className={styles.privacyLegend}>Profile privacy</legend>
              <p className={styles.privacyNote}>Choose what other students see on your public profile.</p>
              <div className={styles.grid}>
                <Field id="profile-section" label="Section">
                  <input id="profile-section" className={formStyles.input} maxLength={30} value={privacy.section}
                    onChange={(event) => { setSaved(false); setPrivacy({ ...privacy, section: event.target.value }); }} />
                </Field>
                <Field id="profile-residence" label="Residence">
                  <select id="profile-residence" className={formStyles.select} value={privacy.residence}
                    onChange={(event) => { setSaved(false); setPrivacy({ ...privacy, residence: event.target.value as Residence | "" }); }}>
                    <option value="">Choose residence</option>
                    <option value="hostellite">Hostellite</option>
                    <option value="day_scholar">Day scholar</option>
                  </select>
                </Field>
                <label className={styles.toggle}><input type="checkbox" checked={privacy.showSection}
                  onChange={(event) => { setSaved(false); setPrivacy({ ...privacy, showSection: event.target.checked }); }} /> Show section on public profile</label>
                <label className={styles.toggle}><input type="checkbox" checked={privacy.showResidence}
                  onChange={(event) => { setSaved(false); setPrivacy({ ...privacy, showResidence: event.target.checked }); }} /> Show residence on public profile</label>
              </div>
            </fieldset>
          </fieldset>
          <div className={styles.saveBar} data-saved={saved || undefined}>
            <div className={styles.saveText}>
              {failure ? <p className={formStyles.error} role="alert">{failure}</p> : null}
              <p className={styles.status} role="status">{saved ? "Profile saved." : ""}</p>
              {!saved && !failure ? <p className={styles.saveHint}>{pending ? "Saving your changes…" : "Changes apply to new uploads and your public profile."}</p> : null}
            </div>
            <div className={styles.saveActions}>
              {saved && current.is_profile_complete && next ? (
                <Link className={`${formStyles.button} ${formStyles.secondary}`} href={next}>Continue</Link>
              ) : null}
              <button className={`${formStyles.button} ${formStyles.primary}`} type="submit" disabled={pending}>
                {pending ? <span className={styles.spinner} aria-hidden="true" /> : null}
                Save profile
              </button>
            </div>
          </div>
        </form>
        {current.locked_school_id || locked ? <SchoolChangeForm open={locked}
          schools={choices.schools.filter((school) => !schools.some((allowedSchool) => allowedSchool.id === school.id))} /> : null}
        {current.is_profile_complete ? <ProfileTabs initialTab={tab} /> : null}
      </div>
    </div>
  );
}
