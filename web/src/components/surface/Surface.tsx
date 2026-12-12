import { isValidElement, type CSSProperties, type ReactNode } from "react";
import { Icon, type IconName } from "@/components/ui/Icon";
import styles from "./Surface.module.css";

export { styles as surface };

/** Page column used by browse, course, upload and staff pages. */
export function PageFrame({ children, narrow, className }: { children: ReactNode; narrow?: boolean; className?: string }) {
  return <div className={`${styles.page} ${narrow ? styles.narrow : ""} ${className ?? ""}`}>{children}</div>;
}

type CardProps = {
  /** A name from the shared icon set, or any icon element. */
  icon: IconName | ReactNode;
  title: ReactNode;
  sub?: ReactNode;
  actions?: ReactNode;
  /** h1 for the page's main card, h2 by default. */
  level?: 1 | 2 | 3;
  id?: string;
  index?: number;
  className?: string;
  children?: ReactNode;
  as?: "section" | "div" | "aside";
  /** Key of the focus mode text in lib/explain. */
  explain?: string;
};

/** White card with the navy icon tile, a title and a muted sub line. */
export function Card({ icon, title, sub, actions, level = 2, id, index = 0, className, children, as = "section", explain }: CardProps) {
  const Heading = level === 1 ? "h1" : level === 3 ? "h3" : "h2";
  const Tag = as;
  const headingId = id ? `${id}-title` : undefined;
  return (
    <Tag id={id} data-explain={explain} className={`${styles.card} ${className ?? ""}`} style={{ ["--i" as string]: index } as CSSProperties}
      aria-labelledby={headingId}>
      <header className={styles.head}>
        <span className={styles.tile} aria-hidden="true">{isValidElement(icon) ? icon : <Icon name={icon as IconName} size={16} />}</span>
        <span className={styles.titles}>
          <Heading id={headingId} className={level === 1 ? styles.pageTitle : styles.title}>{title}</Heading>
          {sub ? <span className={styles.sub}>{sub}</span> : null}
        </span>
        {actions ? <span className={styles.headActions}>{actions}</span> : null}
      </header>
      {children}
    </Tag>
  );
}

export type Tone = "success" | "warning" | "danger" | "blue" | "neutral";

/** Status as a small coloured dot followed by plain text. */
export function StatusDot({ tone = "neutral", children, explain }: { tone?: Tone; children: ReactNode; explain?: string }) {
  return <span className={styles.status} data-tone={tone} data-explain={explain}>{children}</span>;
}
