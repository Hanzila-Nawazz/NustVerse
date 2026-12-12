import styles from "./Badge.module.css";

export type BadgeTone = "neutral" | "blue" | "success" | "warning" | "danger" | "accent";

type BadgeProps = {
  children: React.ReactNode;
  tone?: BadgeTone;
  /** Key of the focus mode text in lib/explain. */
  explain?: string;
};

export function Badge({ children, tone = "neutral", explain }: BadgeProps) {
  return <span data-explain={explain} className={`${styles.badge} ${styles[tone]}`}>{children}</span>;
}
