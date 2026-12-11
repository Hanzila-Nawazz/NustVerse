"use client";

import { useState } from "react";
import type { Resource, UserUpload } from "@/lib/archive";
import { formatDate } from "@/lib/archive";
import { Badge, type BadgeTone } from "@/components/ui/Badge";
import { ResourceDetailDrawer } from "@/components/browse/ResourceDetailDrawer";
import formStyles from "@/components/ui/form.module.css";
import styles from "./ProfileTabs.module.css";

type ProfileTabsProps = {
  bookmarks: Resource[];
  uploads: UserUpload[];
};

type Tab = "bookmarks" | "uploads";

const tabs: { id: Tab; label: string }[] = [
  { id: "bookmarks", label: "Saved bookmarks" },
  { id: "uploads", label: "My uploads" },
];

const statusTone: Record<UserUpload["status"], BadgeTone> = {
  PUBLISHED: "success",
  "IN REVIEW": "warning",
  REJECTED: "danger",
};

export function ProfileTabs({ bookmarks, uploads }: ProfileTabsProps) {
  const [tab, setTab] = useState<Tab>("bookmarks");
  const [saved, setSaved] = useState<Resource[]>(bookmarks);
  const [selected, setSelected] = useState<Resource | null>(null);
  const [announcement, setAnnouncement] = useState("");

  function handleTabKey(
    event: React.KeyboardEvent<HTMLButtonElement>,
    index: number,
  ) {
    if (!["ArrowRight", "ArrowLeft", "Home", "End"].includes(event.key)) {
      return;
    }

    event.preventDefault();
    let nextIndex = index;

    if (event.key === "ArrowRight") nextIndex = (index + 1) % tabs.length;
    if (event.key === "ArrowLeft")
      nextIndex = (index - 1 + tabs.length) % tabs.length;
    if (event.key === "Home") nextIndex = 0;
    if (event.key === "End") nextIndex = tabs.length - 1;

    const next = tabs[nextIndex];
    setTab(next.id);
    document.getElementById(`profile-tab-${next.id}`)?.focus();
  }

  return (
    <section className={styles.section} aria-labelledby="library-title">
      <div className={styles.head}>
        <div>
          <p className={styles.eyebrow}>Your library</p>
          <h2 id="library-title">Saved and submitted</h2>
        </div>
        <p className={styles.headNote}>
          Bookmarks and uploads are attached to your verified NUST account.
        </p>
      </div>

      <div className={styles.tabs} role="tablist" aria-label="Profile library">
        {tabs.map((item, index) => {
          const count = item.id === "bookmarks" ? saved.length : uploads.length;

          return (
            <button
              key={item.id}
              id={`profile-tab-${item.id}`}
              role="tab"
              type="button"
              aria-selected={tab === item.id}
              aria-controls={`profile-panel-${item.id}`}
              tabIndex={tab === item.id ? 0 : -1}
              className={styles.tab}
              onClick={() => setTab(item.id)}
              onKeyDown={(event) => handleTabKey(event, index)}
            >
              {item.label}
              <span className={styles.tabCount}>{count}</span>
            </button>
          );
        })}
      </div>

      <div
        id="profile-panel-bookmarks"
        role="tabpanel"
        aria-labelledby="profile-tab-bookmarks"
        hidden={tab !== "bookmarks"}
        className={styles.panel}
      >
        {saved.length > 0 ? (
          <ul className={styles.list}>
            {saved.map((resource) => (
              <li className={styles.item} key={resource.slug}>
                <p className={styles.meta}>
                  <span className={styles.code}>{resource.courseCode}</span>
                  <span aria-hidden="true">•</span>
                  <span>{resource.term}</span>
                  <span aria-hidden="true">•</span>
                  <span>{resource.type}</span>
                  <span aria-hidden="true">•</span>
                  <span>{resource.format}</span>
                </p>
                <h3 className={styles.itemTitle}>
                  <button
                    type="button"
                    className={styles.titleButton}
                    onClick={() => setSelected(resource)}
                    aria-haspopup="dialog"
                  >
                    {resource.title}
                  </button>
                </h3>
                <p className={styles.byline}>
                  {resource.instructor} / Uploaded by {resource.uploaderBatch}
                </p>
                <div className={styles.itemFooter}>
                  <span className={styles.savedDate}>
                    Saved from {resource.school}
                  </span>
                  <button
                    type="button"
                    className={`${formStyles.button} ${formStyles.secondary} ${formStyles.small}`}
                    onClick={() => {
                      setSaved((current) =>
                        current.filter((item) => item.slug !== resource.slug),
                      );
                      setAnnouncement(`${resource.title} removed from bookmarks.`);
                    }}
                  >
                    Remove
                  </button>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className={styles.empty}>
            No bookmarks yet. Open a resource in the archive and save it for
            later.
          </p>
        )}
      </div>

      <div
        id="profile-panel-uploads"
        role="tabpanel"
        aria-labelledby="profile-tab-uploads"
        hidden={tab !== "uploads"}
        className={styles.panel}
      >
        <ul className={styles.list}>
          {uploads.map((upload) => (
            <li className={styles.item} key={upload.id}>
              <div className={styles.uploadTop}>
                <p className={styles.meta}>
                  <span className={styles.code}>{upload.courseCode}</span>
                  <span aria-hidden="true">•</span>
                  <span>{upload.term}</span>
                  <span aria-hidden="true">•</span>
                  <span>{upload.type}</span>
                </p>
                <Badge tone={statusTone[upload.status]}>{upload.status}</Badge>
              </div>
              <h3 className={styles.uploadTitle}>{upload.title}</h3>
              <p className={styles.byline}>
                Reference {upload.id} / Submitted {formatDate(upload.submittedAt)}
              </p>
              {upload.feedback ? (
                <div className={styles.feedback}>
                  <p className={styles.feedbackLabel}>Moderator feedback</p>
                  <p>{upload.feedback}</p>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      </div>

      <p className={styles.srStatus} role="status" aria-live="polite">
        {announcement}
      </p>

      {selected ? (
        <ResourceDetailDrawer
          resource={selected}
          onClose={() => setSelected(null)}
        />
      ) : null}
    </section>
  );
}
