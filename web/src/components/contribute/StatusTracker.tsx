"use client";

import { useEffect, useState } from "react";
import { api, errorMessage } from "@/lib/api";
import type { Contribution, ResourceStatus } from "@/lib/api-types";
import { heldLabel, isHeld, statusLabels } from "@/lib/archive";
import { Card, StatusDot, surface, type Tone } from "@/components/surface/Surface";
import { Skeleton } from "@/components/ui/Skeleton";
import styles from "./StatusTracker.module.css";

const stages = [
  { title: "Quarantined", detail: "Held in an isolated bucket and never served directly.", explain: "tracker.quarantine" },
  { title: "Malware and hash scan", detail: "ClamAV checks the file and its SHA-256 is compared with existing uploads.", explain: "tracker.scan" },
  { title: "Content check", detail: "AI models and a word list look for abusive language and nudity. A flagged file waits for a moderator's decision.", explain: "tracker.content" },
  { title: "Moderator review", detail: "A moderator checks the course, term, instructor and sharing rights.", explain: "tracker.moderator" },
  { title: "Published", detail: "The file appears in the archive with a signed download link.", explain: "tracker.published" },
] as const;

// The last review reason describes these states. After a resubmission it is out of date.
const reviewed: ResourceStatus[] = ["changes_requested", "rejected", "hidden", "archived"];

const found = {
  text: "Abusive or offensive language in the title, description or file text.",
  image: "An image that looks like nudity or sexual content.",
};

/** Dot colour for a resource status. */
export function resourceTone(status: ResourceStatus): Tone {
  return status === "published" ? "success"
    : status === "rejected" || status === "check_failed" || status === "hidden" ? "danger"
    : status === "changes_requested" ? "warning"
    : status === "pending_review" || status === "processing" ? "blue" : "neutral";
}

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

  const activeStage = status?.status === "processing" ? status.current_revision?.check_status === "passed" ? 2 : 1
    : status?.status === "pending_review" || status?.status === "changes_requested" || status?.status === "rejected" ? 3
    : status?.status === "published" ? stages.length
    : status?.status === "draft" && status.current_revision ? 0
    : status?.status === "check_failed" ? 1 : undefined;
  const failed = status?.status === "check_failed" || status?.status === "rejected" ||
    status?.status === "changes_requested";
  const flags = status?.content_flags ?? [];
  const held = !!status && isHeld(status);
  const StageTitle = headingLevel === 4 ? "h5" : "h3";

  const body = (
    <>
      {resourceKey && !status && !failure ? <Skeleton label="Loading submission status…" variant="lines" count={3} /> : null}
      {failure ? <p className={surface.error} role="alert">{failure}</p> : null}
      {status ? <p className={styles.current} data-explain="tracker.current" role="status">
        <StatusDot explain="tracker.status" tone={held ? "danger" : resourceTone(status.status)}>{held ? heldLabel : statusLabels[status.status]}</StatusDot>
        {status.last_review_reason && reviewed.includes(status.status)
          ? <span className={surface.muted} data-explain="tracker.reason">Reviewer: {status.last_review_reason}</span> : null}
      </p> : null}
      {held ? <div className={styles.held} data-explain="tracker.held">
        <p><strong>The automatic check found:</strong></p>
        <ul>{flags.map((flag) => <li key={flag}>{found[flag]}</li>)}</ul>
        <p>Other students cannot see this upload. A moderator will open it and either approve or reject it, and you will get the decision in your notifications.</p>
        <p>The check can be wrong. If your upload is fine, you do not need to do anything.</p>
      </div> : null}
      <ol className={`${surface.rows} ${styles.list}`} data-explain="tracker.steps">
        {stages.map((stage, index) => {
          const state = activeStage === undefined ? "pending"
            : index < activeStage ? "done" : index === activeStage ? "active" : "pending";
          const flagged = index === 2 && state === "done" && flags.length > 0;
          const label = flagged ? "Flagged" : state === "done" ? "Done" : state === "active" ? status?.status === "rejected" ? statusLabels.rejected : failed ? "Needs attention" : "In progress" : "Waiting";
          const tone: Tone = flagged ? "danger" : state === "done" ? "success" : state === "active" ? status?.status === "rejected" ? "danger" : failed ? "warning" : "blue" : "neutral";
          return (
            <li className={styles.stage} data-explain={stage.explain} data-state={state} key={stage.title}>
              <div className={styles.stageBody}>
                <StageTitle className={styles.stageTitle}>{stage.title}</StageTitle>
                <p>{stage.detail}</p>
              </div>
              {resourceKey ? <StatusDot explain="tracker.stageState" tone={tone}>{label}</StatusDot> : null}
            </li>
          );
        })}
      </ol>
    </>
  );

  // Inside profile rows the tracker sits in an existing card: no card of its own.
  if (headingLevel === 4) {
    return (
      <section className={styles.inline} data-explain="tracker.inline" aria-label="Review progress">
        <h4 className={styles.inlineTitle}>Review progress</h4>
        {body}
      </section>
    );
  }
  return (
    <Card icon="layers" title="What happens after you submit" sub="Every file passes these checks before it is listed"
      index={3} id="tracker" explain="tracker.card">
      {body}
    </Card>
  );
}
