import type { ReactNode } from "react";
import styles from "./PageHeader.module.css";

type PageHeaderProps = {
  eyebrow: string;
  title: string;
  lead?: string;
  width?: "default" | "medium" | "narrow";
  /** Optional controls shown beside the title on wide screens. */
  actions?: ReactNode;
  /** Optional content under the lead, such as badges or tabs. */
  children?: ReactNode;
};

export function PageHeader({
  eyebrow,
  title,
  lead,
  width = "default",
  actions,
  children,
}: PageHeaderProps) {
  const widthClass =
    width === "narrow"
      ? styles.narrow
      : width === "medium"
        ? styles.medium
        : undefined;

  return (
    <header className={styles.header}>
      <div className={`container ${styles.inner}`}>
        <div className={`${styles.content} ${widthClass ?? ""} reveal`}>
          <div className={styles.text}>
            <p className={styles.eyebrow}>{eyebrow}</p>
            <h1 className={styles.title}>{title}</h1>
            {lead ? <p className={styles.lead}>{lead}</p> : null}
          </div>
          {actions ? <div className={styles.actions}>{actions}</div> : null}
        </div>
        {children ? <div className={`${styles.extra} ${widthClass ?? ""}`}>{children}</div> : null}
      </div>
    </header>
  );
}
