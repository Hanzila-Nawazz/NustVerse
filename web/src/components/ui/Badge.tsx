import styles from "./Badge.module.css";

export type BadgeTone = "neutral" | "blue" | "success" | "warning" | "danger" | "accent";

type BadgeProps = {
  children: React.ReactNode;
  tone?: BadgeTone;
};

export function Badge({ children, tone = "neutral" }: BadgeProps) {
  return <span className={`${styles.badge} ${styles[tone]}`}>{children}</span>;
}
