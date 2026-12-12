import type { CSSProperties, ReactNode } from "react";
import { Icon, type IconName } from "./Icon";
import styles from "./Card.module.css";

/**
 * White card from the approved design: 1px hairline, 20px radius, and a
 * header with a 32px navy icon tile, a title and a muted sub line.
 */
export function Card({
  icon, title, sub, titleId, actions, index = 0, className, children, explain,
}: {
  /** Key of the focus mode text in lib/explain. */
  explain?: string;
  icon: IconName;
  title: string;
  sub?: ReactNode;
  /** Id for the title, so the section can be labelled by it. */
  titleId?: string;
  actions?: ReactNode;
  /** Order in the page, used to stagger the entrance. */
  index?: number;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section data-explain={explain} className={`${styles.card} ${className ?? ""}`} aria-labelledby={titleId}
      style={{ "--i": index } as CSSProperties}>
      <CardHead icon={icon} title={title} sub={sub} titleId={titleId} actions={actions} />
      {children}
    </section>
  );
}

/** The card header on its own, for cards built from other elements (forms, fieldsets). */
export function CardHead({ icon, title, sub, titleId, actions }: {
  icon: IconName; title: string; sub?: ReactNode; titleId?: string; actions?: ReactNode;
}) {
  return (
    <header className={styles.head}>
      <span className={styles.tile} aria-hidden="true"><Icon name={icon} size={16} /></span>
      <span className={styles.titles}>
        <h2 className={styles.title} id={titleId}>{title}</h2>
        {sub ? <span className={styles.sub}>{sub}</span> : null}
      </span>
      {actions ? <span className={styles.actions}>{actions}</span> : null}
    </header>
  );
}

/** Plain page heading: one title and one muted line, no eyebrow. */
export function PageTitle({ title, lead, children }: { title: string; lead?: ReactNode; children?: ReactNode }) {
  return (
    <div className={styles.pageTitle}>
      <div className={styles.pageTitleText}>
        <h1>{title}</h1>
        {lead ? <p>{lead}</p> : null}
      </div>
      {children ? <div className={styles.pageTitleActions}>{children}</div> : null}
    </div>
  );
}

export const cardStyles = styles;
