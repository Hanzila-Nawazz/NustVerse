import { Badge } from "@/components/ui/Badge";
import styles from "./StatusTracker.module.css";

const stages = [
  {
    title: "Quarantined",
    detail: "The file is held in an isolated bucket and never served directly.",
  },
  {
    title: "Malware and hash scan",
    detail: "ClamAV checks the file and its SHA-256 is compared with existing uploads.",
  },
  {
    title: "Moderator review",
    detail: "A moderator checks the course, term, instructor, and sharing rights.",
  },
  {
    title: "Published",
    detail: "The resource appears in the archive with a signed download link.",
  },
] as const;

type StatusTrackerProps = {
  activeStage?: number;
};

export function StatusTracker({ activeStage }: StatusTrackerProps) {
  return (
    <section className={styles.tracker} aria-labelledby="tracker-title">
      <div className={styles.head}>
        <div>
          <p className={styles.eyebrow}>Review pipeline</p>
          <h2 id="tracker-title">What happens after you submit</h2>
        </div>
        <p className={styles.lead}>
          Every file moves through four stages before students can download it.
        </p>
      </div>

      <ol className={styles.list}>
        {stages.map((stage, index) => {
          const state =
            activeStage === undefined
              ? "pending"
              : index < activeStage
                ? "done"
                : index === activeStage
                  ? "active"
                  : "pending";
          const label =
            state === "done" ? "Done" : state === "active" ? "Active" : "Pending";
          const tone =
            state === "done" ? "success" : state === "active" ? "blue" : "neutral";

          return (
            <li className={`${styles.stage} ${styles[state]}`} key={stage.title}>
              <span className={styles.number}>
                {String(index + 1).padStart(2, "0")}
              </span>
              <div className={styles.stageBody}>
                <h3>{stage.title}</h3>
                <p>{stage.detail}</p>
              </div>
              <Badge tone={tone}>{label}</Badge>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
