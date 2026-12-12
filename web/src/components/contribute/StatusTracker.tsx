"use client";

import { useEffect, useState } from "react";
import { api, errorMessage } from "@/lib/api";
import type { Contribution } from "@/lib/api-types";
import { statusLabels } from "@/lib/archive";
import formStyles from "@/components/ui/form.module.css";
import { Badge } from "@/components/ui/Badge";
import styles from "./StatusTracker.module.css";
import { Skeleton } from "@/components/ui/Skeleton";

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

type StatusTrackerProps = { resourceId?: string; initial?: Contribution; headingLevel?: 2 | 4 };

export function StatusTracker({ resourceId, initial, headingLevel = 2 }: StatusTrackerProps) {
  const [status, setStatus] = useState(initial);
  const [failure, setFailure] = useState("");
  const resourceKey = resourceId ?? initial?.id;

  useEffect(() => {
    if (!resourceKey) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function poll(id: string) {
      try {
        const result = await api.manage(id, controller.signal);
        if (controller.signal.aborted) return;
        setStatus(result);
        setFailure("");
        if (result.status === "processing" || result.status === "pending_review") {
          timer = setTimeout(() => void poll(id), result.status === "processing" ? 5000 : 20000);
        }
      } catch (error) {
        if (controller.signal.aborted) return;
        setFailure(errorMessage(error));
        timer = setTimeout(() => void poll(id), 20000);
      }
    }
    void poll(resourceKey);
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [resourceKey]);

  const activeStage = status?.status === "processing" ? 1
    : status?.status === "pending_review" || status?.status === "changes_requested" || status?.status === "rejected" ? 2
    : status?.status === "published" ? stages.length
    : status?.status === "draft" && status.current_revision ? 0
    : status?.status === "check_failed" ? 1 : undefined;
  const failed = status?.status === "check_failed" || status?.status === "rejected" ||
    status?.status === "changes_requested";
  const Title = headingLevel === 4 ? "h4" : "h2";
  const StageTitle = headingLevel === 4 ? "h5" : "h3";

  return (
    <section className={styles.tracker} aria-labelledby="tracker-title">
      <div className={styles.head}>
        <div>
          <p className={styles.eyebrow}>Review pipeline</p>
          <Title id="tracker-title" className={styles.title}>What happens after you submit</Title>
        </div>
        <p className={styles.lead}>
          Every file moves through four stages before students can download it.
        </p>
      </div>

      {resourceKey && !status && !failure ? <Skeleton label="Loading submission status…" variant="lines" count={3} /> : null}
      {failure ? <p className={formStyles.error} role="alert">{failure}</p> : null}
      {status ? <p className={formStyles.feedback} role="status">
        {statusLabels[status.status]}{status.last_review_reason ? ` · ${status.last_review_reason}` : ""}
      </p> : null}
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
            state === "done" ? "Done" : state === "active" ? failed ? "Needs attention" : "Active" : "Pending";
          const tone =
            state === "done" ? "success" : state === "active" ? failed ? "warning" : "blue" : "neutral";

          return (
            <li className={`${styles.stage} ${styles[state]}`} key={stage.title}>
              <span className={styles.number}>
                {String(index + 1).padStart(2, "0")}
              </span>
              <div className={styles.stageBody}>
                <StageTitle className={styles.stageTitle}>{stage.title}</StageTitle>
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
