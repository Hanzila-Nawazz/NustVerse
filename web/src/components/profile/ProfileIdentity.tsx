import Link from "next/link";
import type { ReactNode } from "react";
import { Avatar } from "@/components/ui/Avatar";
import { Icon } from "@/components/ui/Icon";
import styles from "./ProfileIdentity.module.css";

type ProfileIdentityProps = {
  name: string;
  email: string;
  campus?: string;
  school?: string;
  programme?: string;
  batch?: number;
  complete: boolean;
  publicHref?: string;
  /** Profile photo URL. Falls back to initials. */
  photoSrc?: string | null;
  /** Slot for photo controls ("Change photo" and "Remove"). */
  photoActions?: ReactNode;
  /** True while a photo upload or removal is running. */
  photoBusy?: boolean;
};

/** Identity card: photo, name, verified email and academic details as plain text. */
export function ProfileIdentity({
  name, email, campus, school, programme, batch, complete, publicHref, photoSrc, photoActions, photoBusy,
}: ProfileIdentityProps) {
  const details = [programme, school, campus, batch ? `Batch ${batch}` : undefined].filter(Boolean);
  return (
    <aside className={styles.card} data-explain="profile.identity" aria-label="Your account">
      <div className={styles.top}>
        <span className={styles.avatarWrap} aria-busy={photoBusy || undefined}>
          <Avatar name={name} email={email} src={photoSrc} size="xl" explain="profile.avatar" />
          {photoBusy ? <span className={styles.photoSpinner} aria-hidden="true" /> : null}
        </span>
        <div className={styles.who}>
          <p className={styles.name} data-explain="profile.name">{name || "New student"}</p>
          <p className={styles.email}>
            <span className={styles.emailText} data-explain="profile.email" title={email}>{email}</span>
            <span className={styles.verified} data-explain="profile.verified"><Icon name="check" size={14} /> Verified</span>
          </p>
        </div>
      </div>
      {details.length ? <p className={styles.details} data-explain="profile.academic">{details.join(" · ")}</p> : null}
      {!complete ? <p className={styles.incomplete} data-explain="profile.incomplete">Profile incomplete. Fill in the details to finish.</p> : null}
      {photoActions ? <div className={styles.photoActions}>{photoActions}</div> : null}
      {publicHref ? (
        <Link className={styles.link} data-explain="profile.publicLink" href={publicHref}>
          View public profile <Icon name="arrow" size={15} />
        </Link>
      ) : null}
    </aside>
  );
}
