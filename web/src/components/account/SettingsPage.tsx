"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { api, errorMessage, sessionUser } from "@/lib/api";
import type { Campus, NotificationPreferences, Profile, Quota, School } from "@/lib/api-types";
import { listCatalogue } from "@/lib/catalogue";
import { Card, cardStyles } from "@/components/ui/Card";
import { Icon, type IconName } from "@/components/ui/Icon";
import formStyles from "@/components/ui/form.module.css";
import { SchoolChangeForm } from "@/components/profile/SchoolChangeForm";
import { IfAllowed } from "@/lib/staffSession";
import styles from "./Account.module.css";

type Status = { tone: "saving" | "saved" | "error"; text: string };

const sections: { id: string; label: string; icon: IconName; explain: string }[] = [
  { id: "notifications", label: "Notifications", icon: "bell", explain: "settings.navNotifications" },
  { id: "privacy", label: "Privacy", icon: "lock", explain: "settings.navPrivacy" },
  { id: "account", label: "Account", icon: "user", explain: "settings.navAccount" },
  { id: "school", label: "School", icon: "home", explain: "settings.navSchool" },
  { id: "uploads", label: "Uploads", icon: "upload", explain: "settings.navUploads" },
];

type Loaded = { profile: Profile; schools: School[]; campuses: Campus[] };

export function SettingsPage() {
  const [loaded, setLoaded] = useState<Loaded>();
  const [failure, setFailure] = useState("");
  const [active, setActive] = useState(sections[0].id);
  const [preferences, setPreferences] = useState<NotificationPreferences>();

  useEffect(() => {
    const controller = new AbortController();
    const signal = controller.signal;
    Promise.all([api.profile(signal), listCatalogue("schools", {}, signal), listCatalogue("campuses", {}, signal)])
      .then(([profile, schools, campuses]) => { if (!signal.aborted) setLoaded({ profile, schools, campuses }); })
      .catch((error) => { if (!signal.aborted) setFailure(errorMessage(error)); });
    return () => controller.abort();
  }, []);

  // Highlight the section nearest the top of the viewport.
  useEffect(() => {
    const targets = sections.map(({ id }) => document.getElementById(id)).filter((node): node is HTMLElement => !!node);
    const observer = new IntersectionObserver((entries) => {
      const visible = entries.filter((entry) => entry.isIntersecting)
        .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
      if (visible[0]) setActive(visible[0].target.id);
    }, { rootMargin: "-80px 0px -55% 0px" });
    targets.forEach((node) => observer.observe(node));
    return () => observer.disconnect();
  }, []);

  return (
    <div className={cardStyles.page}>
      <div className={styles.settingsLayout}>
        <nav className={styles.sectionNav} data-explain="settings.nav" aria-label="Settings sections">
          <p className={styles.sectionNavTitle}>Settings</p>
          <ul>
            {sections.map((section) => (
              <li key={section.id}>
                <a href={`#${section.id}`} data-explain={section.explain} aria-current={active === section.id ? "true" : undefined}
                  onClick={() => setActive(section.id)}>
                  <Icon name={section.icon} size={16} /> {section.label}
                </a>
              </li>
            ))}
          </ul>
        </nav>
        <div className={styles.settingsCards}>
          {failure ? <p className={formStyles.error} data-explain="settings.error" role="alert">{failure}</p> : null}
          <div id="notifications" className={styles.anchor}><EmailNotificationsCard preferences={preferences} onChange={setPreferences} /></div>
          <div id="privacy" className={styles.anchor}><PrivacyCard loaded={loaded} onSaved={(profile) =>
            setLoaded((current) => current && { ...current, profile })} /></div>
          <div id="account" className={styles.anchor}><AccountCard email={loaded?.profile.email} preferences={preferences} /></div>
          <div id="school" className={styles.anchor}><SchoolCard loaded={loaded} /></div>
          <div id="uploads" className={styles.anchor}><UploadsCard /></div>
        </div>
      </div>
    </div>
  );
}

function StatusLine({ status, fallback }: { status?: Status; fallback?: string }) {
  return (
    <p className={status?.tone === "error" ? styles.statusError : styles.status} data-explain="settings.status"
      role={status?.tone === "error" ? "alert" : "status"}>
      {status?.tone === "saved" ? <Icon name="check" size={14} /> : null}
      {status?.text ?? fallback}
    </p>
  );
}

/** One labelled toggle switch row. */
function SwitchRow({ label, hint, checked, disabled, onChange, explain }: {
  label: string; hint: string; checked: boolean; disabled: boolean; onChange: (value: boolean) => void;
  /** Key of the focus mode text in lib/explain. */
  explain: string;
}) {
  const id = useId();
  const hintId = useId();
  return (
    <div className={styles.settingRow} data-explain={explain}>
      <div className={styles.settingText}>
        <label htmlFor={id} className={styles.settingLabel}>{label}</label>
        <p id={hintId} className={styles.settingHint}>{hint}</p>
      </div>
      <span className={styles.switchWrap}>
        <input id={id} type="checkbox" role="switch" className={styles.switch} checked={checked}
          disabled={disabled} aria-describedby={hintId} onChange={(event) => onChange(event.target.checked)} />
      </span>
    </div>
  );
}

/** Email on or off, and which verified address receives it. Saves as soon as a choice changes. */
function EmailNotificationsCard({ preferences, onChange: setPreferences }: {
  preferences?: NotificationPreferences; onChange: (value: NotificationPreferences | undefined) => void;
}) {
  const enabled = preferences?.email_enabled;
  const group = useId();
  const [status, setStatus] = useState<Status>();
  const request = useRef(0);

  useEffect(() => {
    const controller = new AbortController();
    api.notificationPreferences(controller.signal).then((value) => {
      if (!controller.signal.aborted) setPreferences(value);
    }).catch((error) => {
      if (!controller.signal.aborted) setStatus({ tone: "error", text: errorMessage(error) });
    });
    return () => controller.abort();
  }, [setPreferences]);

  async function change(next: { email_enabled?: boolean; email_to?: string }) {
    if (!preferences) return;
    const previous = preferences;
    const ticket = ++request.current;
    setPreferences({ ...preferences, ...next });
    setStatus({ tone: "saving", text: "Saving…" });
    try {
      const saved = await api.saveNotificationPreferences({ email_enabled: preferences.email_enabled, ...next });
      if (ticket !== request.current) return;
      setPreferences(saved);
      setStatus({ tone: "saved", text: saved.email_enabled ? `Saved. Email goes to ${saved.email_to}.` : "Saved. Emails are off." });
    } catch (error) {
      if (ticket !== request.current) return;
      setPreferences(previous);
      setStatus({ tone: "error", text: errorMessage(error) });
    }
  }

  return (
    <Card icon="bell" title="Notifications" sub="What we email you, and where" titleId="notifications-settings-title" explain="settings.notifications">
      <SwitchRow label="Email me about my uploads" explain="settings.emailSwitch"
        hint="When a reviewer asks for changes or does not accept something you shared. Everything else stays in your notifications inbox."
        checked={enabled ?? false} disabled={enabled === undefined || status?.tone === "saving"} onChange={(value) => void change({ email_enabled: value })} />
      {preferences && preferences.addresses.length > 1 ? (
        <fieldset className={styles.addresses} data-explain="settings.emailTo" disabled={!enabled || status?.tone === "saving"}>
          <legend>Send email to</legend>
          {preferences.addresses.map(({ email, verified }) => (
            <label key={email}>
              <input type="radio" name={group} checked={preferences.email_to === email} disabled={!verified}
                onChange={() => void change({ email_to: email })} />
              <span>{email}</span>
              {verified ? null : <span className={styles.settingHint} data-explain="settings.unverified">Verify it under Account first</span>}
            </label>
          ))}
        </fieldset>
      ) : null}
      <StatusLine status={status} fallback={enabled === undefined ? "Loading your preference…" : ""} />
      <Link className={styles.cardLink} data-explain="settings.openNotifications" href="/notifications">Open notifications <Icon name="arrow" size={15} /></Link>
    </Card>
  );
}

/** Public profile visibility of section and residence. Sends the full profile payload. */
function PrivacyCard({ loaded, onSaved }: { loaded?: Loaded; onSaved: (profile: Profile) => void }) {
  const [status, setStatus] = useState<Status>();
  const [saving, setSaving] = useState(false);
  const profile = loaded?.profile;
  const ready = Boolean(profile?.is_profile_complete && profile.programme_id);

  async function change(key: "show_section" | "show_residence", value: boolean) {
    if (!profile || !ready) return;
    setSaving(true);
    setStatus({ tone: "saving", text: "Saving…" });
    try {
      const saved = await api.saveProfile({
        display_name: profile.display_name, programme_id: profile.programme_id,
        admission_year: profile.admission_year, section: profile.section ?? null, residence: profile.residence ?? null,
        show_section: profile.show_section, show_residence: profile.show_residence, [key]: value,
      });
      onSaved(saved);
      setStatus({ tone: "saved", text: "Saved." });
    } catch (error) {
      setStatus({ tone: "error", text: errorMessage(error) });
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card icon="lock" title="Privacy" sub="What other students see on your public profile" titleId="privacy-settings-title" index={1} explain="settings.privacy">
      <SwitchRow label="Show my section" explain="settings.showSection" hint={profile?.section ? `Section ${profile.section}` : "No section set yet. Add it on your profile."}
        checked={profile?.show_section ?? false} disabled={!ready || saving} onChange={(value) => void change("show_section", value)} />
      <SwitchRow label="Show my residence" explain="settings.showResidence"
        hint={profile?.residence ? (profile.residence === "hostellite" ? "Hostellite" : "Day scholar") : "No residence set yet. Add it on your profile."}
        checked={profile?.show_residence ?? false} disabled={!ready || saving} onChange={(value) => void change("show_residence", value)} />
      <StatusLine status={status}
        fallback={!profile ? "Loading…" : !ready ? "Complete your profile to change these." : ""} />
      <Link className={styles.cardLink} data-explain="settings.publicProfile" href={sessionUser() ? `/users/${sessionUser()}` : "/profile"}>
        View your public profile <Icon name="arrow" size={15} />
      </Link>
    </Card>
  );
}

function AccountCard({ email: own, preferences }: { email?: string; preferences?: NotificationPreferences }) {
  const addresses = preferences?.addresses ?? (own ? [{ email: own, verified: true }] : []);
  // Each address has its own password. The link goes to the address the student reads mail at.
  const email = preferences?.email_to ?? own;
  const router = useRouter();
  const [status, setStatus] = useState<Status>();
  const [busy, setBusy] = useState<"reset" | "verify" | "out">();

  async function resetPassword() {
    if (!email) return;
    setBusy("reset");
    setStatus({ tone: "saving", text: "Sending…" });
    try {
      await api.reset(email);
      setStatus({ tone: "saved", text: `Reset link sent to ${email}.` });
    } catch (error) {
      setStatus({ tone: "error", text: errorMessage(error) });
    } finally {
      setBusy(undefined);
    }
  }

  async function verify(address: string) {
    setBusy("verify");
    setStatus({ tone: "saving", text: "Sending…" });
    try {
      await api.register(address);
      setStatus({ tone: "saved", text: `Link sent to ${address}. Open it and choose a password for that address.` });
    } catch (error) {
      setStatus({ tone: "error", text: errorMessage(error) });
    } finally {
      setBusy(undefined);
    }
  }

  async function signOut() {
    setBusy("out");
    try {
      await api.logout();
      router.replace("/");
    } catch (error) {
      setStatus({ tone: "error", text: errorMessage(error) });
      setBusy(undefined);
    }
  }

  return (
    <Card icon="user" title="Account" sub="Your sign-in details" titleId="account-settings-title" index={2} explain="settings.account">
      <dl className={styles.facts} data-explain="settings.emails">
        <div>
          <dt>{addresses.length > 1 ? "NUST emails that open this account" : "NUST email"}</dt>
          {addresses.length ? addresses.map((address) => (
            <dd key={address.email}>
              <span className={styles.ellipsis} title={address.email}>{address.email}</span>
              {address.verified ? <span className={styles.verified} data-explain="settings.verified"><Icon name="check" size={14} /> Verified</span> : (
                <button type="button" className={styles.verifyLink} data-explain="settings.verifyAddress" disabled={!!busy}
                  aria-label={`Verify ${address.email}`} onClick={() => void verify(address.email)}>Verify</button>
              )}
            </dd>
          )) : <dd>Loading…</dd>}
        </div>
      </dl>
      <div className={styles.buttonRow}>
        <button type="button" className={`${formStyles.button} ${formStyles.secondary}`} data-explain="settings.changePassword"
          disabled={!email || !!busy} onClick={() => void resetPassword()}>
          <Icon name="lock" size={16} /> Change password
        </button>
        <button type="button" className={`${formStyles.button} ${formStyles.secondary} ${styles.danger}`} data-explain="settings.signOut"
          disabled={!!busy} onClick={() => void signOut()}>
          {busy === "out" ? "Signing out…" : "Sign out"}
        </button>
      </div>
      <StatusLine status={status} fallback={addresses.length > 1 ? `The password link goes to ${email}. Each address has its own password.` : "We email you a link to set a new password."} />
    </Card>
  );
}

function SchoolCard({ loaded }: { loaded?: Loaded }) {
  const profile = loaded?.profile;
  const schoolId = profile?.school_id ?? profile?.locked_school_id;
  const school = loaded?.schools.find((item) => item.id === schoolId);
  const campus = loaded?.campuses.find((item) => item.id === (profile?.campus_id ?? school?.campus_id));
  const allowed = new Set([...(profile?.approved_school_ids ?? []), ...(profile?.locked_school_id ? [profile.locked_school_id] : [])]);
  const others = loaded?.schools.filter((item) => !allowed.has(item.id)) ?? [];

  return (
    <Card icon="home" title="School" sub="Your school decides which courses you see first" titleId="school-settings-title" index={3} explain="settings.school">
      <dl className={styles.facts} data-explain="settings.currentSchool">
        <div>
          <dt>Current school</dt>
          <dd>{!loaded ? "Loading…" : [school?.name, campus?.name].filter(Boolean).join(" · ") || "Not set yet"}</dd>
        </div>
      </dl>
      {loaded && profile?.locked_school_id && others.length ? (
        <SchoolChangeForm open={false} schools={others} className={styles.changeSchool} />
      ) : loaded ? (
        <p className={styles.settingHint} data-explain="settings.schoolNote">
          Your school is not locked to your email domain. Change it on your <Link href="/profile">profile</Link>.
        </p>
      ) : null}
    </Card>
  );
}

function UploadsCard() {
  const [quota, setQuota] = useState<Quota>();
  const [failure, setFailure] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    api.quota(controller.signal).then((value) => { if (!controller.signal.aborted) setQuota(value); })
      .catch((error) => { if (!controller.signal.aborted) setFailure(errorMessage(error)); });
    return () => controller.abort();
  }, []);

  const share = quota && quota.daily_limit ? Math.min(1, quota.used_today / quota.daily_limit) : 0;
  return (
    <Card icon="upload" title="Uploads" sub="Today's upload allowance" titleId="uploads-settings-title" index={4} explain="settings.uploads">
      {failure ? <p className={styles.statusError} data-explain="settings.error" role="alert">{failure}</p> : null}
      <div className={styles.quota}>
        <p className={styles.quotaNumbers} data-explain="settings.quotaCount">
          <b>{quota ? quota.used_today : "–"}</b> of {quota ? quota.daily_limit : "–"} used today
        </p>
        <p className={styles.settingHint} data-explain="settings.quotaLeft">{quota ? `${quota.remaining_today} left. The count starts again each day.` : "Loading…"}</p>
        <div className={styles.bar} data-explain="settings.quotaBar" role="progressbar" aria-label="Uploads used today"
          aria-valuemin={0} aria-valuemax={quota?.daily_limit ?? 0} aria-valuenow={quota?.used_today ?? 0}>
          <span style={{ transform: `scaleX(${share})` }} />
        </div>
      </div>
      <IfAllowed area="upload" action="edit"><Link className={styles.cardLink} data-explain="settings.shareLink" href="/contribute">Share material <Icon name="arrow" size={15} /></Link></IfAllowed>
    </Card>
  );
}
