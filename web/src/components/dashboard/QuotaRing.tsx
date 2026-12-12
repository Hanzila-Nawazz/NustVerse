import { CountUp } from "@/components/motion/CountUp";
import styles from "./Dashboard.module.css";

/** Ring showing uploads used today out of the daily limit. */
export function QuotaRing({ used, limit }: { used: number; limit: number }) {
  const ratio = limit > 0 ? Math.min(1, used / limit) : 0;
  const radius = 34;
  const circumference = 2 * Math.PI * radius;
  return (
    <div className={styles.ring}>
      <svg viewBox="0 0 80 80" width="88" height="88" aria-hidden="true">
        <circle cx="40" cy="40" r={radius} className={styles.ringTrack} />
        <circle cx="40" cy="40" r={radius} className={styles.ringValue}
          strokeDasharray={circumference}
          style={{ ["--ring-offset" as string]: String(circumference * (1 - ratio)), ["--ring-full" as string]: String(circumference) }} />
      </svg>
      <span className={styles.ringLabel}><CountUp value={used} /><span className={styles.ringOf}>/{limit}</span></span>
    </div>
  );
}
