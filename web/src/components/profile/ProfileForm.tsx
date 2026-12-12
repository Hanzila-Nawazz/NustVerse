"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { api, ApiError, errorMessage } from "@/lib/api";
import { listCatalogue } from "@/lib/catalogue";
import type { Campus, Profile, Programme, Residence, School } from "@/lib/api-types";
import { clearSignup, signupName } from "@/lib/auth";
import { CardHead } from "@/components/ui/Card";
import { Icon } from "@/components/ui/Icon";
import { Field, fieldDescribedBy } from "@/components/ui/Field";
import { OptionCombobox } from "@/components/ui/OptionCombobox";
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

export function ProfileForm({ next, tab, upload }: { next: string; tab?: string; upload?: string }) {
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

  return loaded ? <AcademicProfile {...loaded} next={next} tab={tab} upload={upload} /> : failure ? (
    <p className={formStyles.error} data-explain="profile.error" role="alert">{failure}</p>
  ) : (
    <div className={styles.layout}>
      <Skeleton label="Loading your profile…" variant="lines" count={4} className={styles.identitySkeleton} />
      <Skeleton label="" variant="form" count={6} />
    </div>
  );
}

function AcademicProfile({ profile, choices, next, tab, upload }: { profile: Profile; choices: Choices; next: string; tab?: string; upload?: string }) {
  const user = useSession();
  const { refresh: refreshAccount } = useStaffSession();
  const [locked, setLocked] = useState(false);
  // Visibility of these two lives in Settings; the profile keeps the values.
  const [privacy, setPrivacy] = useState<{ section: string; residence: Residence | "" }>({
    section: profile.section ?? "", residence: profile.residence ?? "",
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
        show_section: current.show_section, show_residence: current.show_residence,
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
        {!current.is_profile_complete ? <div className={styles.banner} data-explain="profile.banner">
          <p className={styles.bannerTitle}>Complete your academic details</p>
          <p>Your NUST email is verified. Finish the details below to unlock uploads, bookmarks and helpful votes.</p>
        </div> : null}
        <form className={styles.form} onSubmit={handleSubmit} noValidate>
          <fieldset className={formStyles.busyFields} disabled={pending}>
            <section className={styles.card} data-explain="profile.student" aria-labelledby="profile-card-title" style={{ ["--i" as string]: 1 }}>
              <CardHead icon="user" title="Student details" titleId="profile-card-title"
                sub="Shown on your uploads and keeps bookmarks tied to your batch" />
              <div className={styles.grid}>
                <Field id="fullName" label="Full name" required error={errors.fullName} explain="profile.fullName">
                  <input id="fullName" className={formStyles.input} name="fullName" autoComplete="name" required
                    value={values.fullName} maxLength={120} onChange={(event) => update("fullName", event.target.value)}
                    aria-invalid={Boolean(errors.fullName)} aria-describedby={fieldDescribedBy("fullName", undefined, errors.fullName)} />
                </Field>
                <Field id="profile-email" label="Verified NUST email" explain="profile.emailField">
                  <div className={styles.emailRow}>
                    <input id="profile-email" className={formStyles.input} type="email" value={current.email} readOnly
                      aria-describedby="profile-email-hint" />
                  </div>
                  <p className={styles.verifiedHint} id="profile-email-hint">
                    <Icon name="check" size={14} /> Verified. This address is locked to your NUST account.
                  </p>
                </Field>
                <Field id="batch" label="Batch" required hint="Use your four-digit admission year." error={errors.batch} explain="profile.batch">
                  <input id="batch" className={formStyles.input} name="batch" inputMode="numeric" maxLength={4} required
                    placeholder="2026" value={values.batch} readOnly={current.admission_year !== undefined}
                    onChange={(event) => update("batch", event.target.value)}
                    aria-invalid={Boolean(errors.batch)} aria-describedby={fieldDescribedBy("batch", true, errors.batch)} />
                </Field>
                <Field id="profile-campus" label="Campus" required explain="profile.campus">
                  <select id="profile-campus" className={formStyles.select} value={values.campus} onChange={(event) => update("campus", event.target.value)} required>
                    <option value="">Choose a campus</option>
                    {campuses.map((option) => <option key={option.id} value={option.id}>{option.name}</option>)}
                  </select>
                </Field>
                <Field id="profile-school" label="School" required explain="profile.school">
                  <select id="profile-school" className={formStyles.select} value={values.school} onChange={(event) => update("school", event.target.value)} required>
                    <option value="">Choose a school</option>
                    {schools.filter((school) => school.campus_id === values.campus).map((school) =>
                      <option key={school.id} value={school.id}>{school.abbreviation}</option>)}
                  </select>
                </Field>
                <Field id="programme" label="Programme" required error={errors.programme} explain="profile.programme">
                  <OptionCombobox id="programme" value={values.programme} onChange={(value) => update("programme", value)} required
                    invalid={Boolean(errors.programme)} describedBy={fieldDescribedBy("programme", undefined, errors.programme)}
                    emptyLabel="Choose a programme" placeholder="Type to search programmes" listLabel="Programmes"
                    options={programmes.map((programme) => ({ value: programme.id, label: programme.name }))} />
                </Field>
              </div>
            </section>
            <div className={styles.card} data-explain="profile.privacy" style={{ ["--i" as string]: 2 }}>
            <CardHead icon="home" title="Section and residence"
              sub={<>Optional. Choose whether they show on your public profile in <Link href="/settings#privacy">Settings</Link></>} />
            <fieldset className={styles.privacy}>
              <legend className="srOnly">Section and residence</legend>
              <div className={styles.grid}>
                <Field id="profile-section" label="Section" explain="profile.section">
                  <input id="profile-section" className={formStyles.input} maxLength={30} value={privacy.section}
                    onChange={(event) => { setSaved(false); setPrivacy({ ...privacy, section: event.target.value }); }} />
                </Field>
                <Field id="profile-residence" label="Residence" explain="profile.residence">
                  <select id="profile-residence" className={formStyles.select} value={privacy.residence}
                    onChange={(event) => { setSaved(false); setPrivacy({ ...privacy, residence: event.target.value as Residence | "" }); }}>
                    <option value="">Choose residence</option>
                    <option value="hostellite">Hostellite</option>
                    <option value="day_scholar">Day scholar</option>
                  </select>
                </Field>
              </div>
            </fieldset>
            </div>
          </fieldset>
          <div className={styles.saveBar} data-explain="profile.saveBar" data-saved={saved || undefined}>
            <div className={styles.saveText}>
              {failure ? <p className={formStyles.error} data-explain="profile.error" role="alert">{failure}</p> : null}
              <p className={styles.status} data-explain="profile.saved" role="status">{saved ? "Profile saved." : ""}</p>
              {!saved && !failure ? <p className={styles.saveHint}>{pending ? "Saving your changes…" : "Changes apply to new uploads and your public profile."}</p> : null}
            </div>
            <div className={styles.saveActions}>
              {saved && current.is_profile_complete && next ? (
                <Link className={`${formStyles.button} ${formStyles.secondary}`} data-explain="profile.continue" href={next}>Continue</Link>
              ) : null}
              <button className={`${formStyles.button} ${formStyles.primary}`} data-explain="profile.save" type="submit" disabled={pending}>
                {pending ? <span className={styles.spinner} aria-hidden="true" /> : null}
                Save profile
              </button>
            </div>
          </div>
        </form>
        {locked ? <SchoolChangeForm open={locked}
          schools={choices.schools.filter((school) => !schools.some((allowedSchool) => allowedSchool.id === school.id))} /> : null}
      </div>
      {current.is_profile_complete ? <div className={styles.library}><ProfileTabs initialTab={tab} initialUpload={upload} /></div> : null}
    </div>
  );
}
