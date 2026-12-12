import Link from "next/link";
import type { ReactNode } from "react";
import { Avatar } from "@/components/ui/Avatar";
import { Badge } from "@/components/ui/Badge";
import { hueStyle } from "@/lib/school";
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
  /** Profile photo URL, once the API offers one. Falls back to initials. */
  photoSrc?: string | null;
  /**
   * Slot for photo controls (for example "Change photo" and "Remove").
   * Nothing renders here until avatar upload is wired up.
   */
  photoActions?: ReactNode;
  /** True while a photo upload or removal is running. */
  photoBusy?: boolean;
};

export function ProfileIdentity({
  name, email, campus, school, programme, batch, complete, publicHref, photoSrc, photoActions, photoBusy,
}: ProfileIdentityProps) {
  return (
    <aside className={`${styles.card} hue reveal`} style={hueStyle(school)} aria-label="Your account">
      <div className={styles.cover} aria-hidden="true" />
      <div className={styles.body}>
        <div className={styles.photo}>
          <span className={styles.avatarWrap} aria-busy={photoBusy || undefined}>
            <Avatar name={name} email={email} src={photoSrc} size="xl" />
            {photoBusy ? <span className={styles.photoSpinner} aria-hidden="true" /> : null}
          </span>
          {photoActions ? <div className={styles.photoActions}>{photoActions}</div> : null}
        </div>
        <p className={styles.name}>{name || "New student"}</p>
        <p className={styles.email}>{email}</p>
        <ul className={styles.badges} aria-label="Account details">
          <li><Badge tone="success">Email verified</Badge></li>
          {school ? <li><span className={styles.schoolChip}>{school}</span></li> : null}
          {batch ? <li><Badge>Batch {batch}</Badge></li> : null}
          {!complete ? <li><Badge tone="warning">Profile incomplete</Badge></li> : null}
        </ul>
        {programme || campus ? (
          <dl className={styles.facts}>
            {programme ? <div><dt>Programme</dt><dd>{programme}</dd></div> : null}
            {campus ? <div><dt>Campus</dt><dd>{campus}</dd></div> : null}
          </dl>
        ) : null}
        {publicHref ? <Link className={styles.link} href={publicHref}>View public profile</Link> : null}
      </div>
    </aside>
  );
}
