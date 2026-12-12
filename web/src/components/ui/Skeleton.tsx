import styles from "./Skeleton.module.css";

type SkeletonProps = {
  /** Announced to assistive technology while the shimmer is shown. */
  label: string;
  variant?: "lines" | "cards" | "form" | "list";
  count?: number;
  className?: string;
};

/**
 * Shimmer placeholder for loading data. The label stays in a live status
 * region so screen readers hear the same message the old text loader gave.
 */
export function Skeleton({ label, variant = "lines", count = 3, className }: SkeletonProps) {
  const items = Array.from({ length: count }, (_, index) => index);
  return (
    <div className={`${styles.root} ${styles[variant]} ${className ?? ""}`}>
      <p className="srOnly" role="status">{label}</p>
      {variant === "lines" ? items.map((index) => (
        <span key={index} className={`skeleton ${styles.line}`} aria-hidden="true" />
      )) : null}
      {variant === "cards" || variant === "list" ? items.map((index) => (
        <div key={index} className={styles.card} aria-hidden="true">
          <span className={`skeleton ${styles.meta}`} />
          <span className={`skeleton ${styles.title}`} />
          <span className={`skeleton ${styles.line}`} />
          <span className={`skeleton ${styles.short}`} />
        </div>
      )) : null}
      {variant === "form" ? (
        <div className={styles.formCard} aria-hidden="true">
          <span className={`skeleton ${styles.title}`} />
          <div className={styles.formGrid}>
            {items.map((index) => (
              <div key={index} className={styles.field}>
                <span className={`skeleton ${styles.label}`} />
                <span className={`skeleton ${styles.input}`} />
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}
