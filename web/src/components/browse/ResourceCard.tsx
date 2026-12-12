"use client";

import { useState } from "react";
import { api, errorMessage } from "@/lib/api";
import type { SearchResult } from "@/lib/api-types";
import { termLabel } from "@/lib/archive";
import formStyles from "@/components/ui/form.module.css";
import styles from "./ResourceCard.module.css";
import { formatBytes } from "@/lib/validation";

type ResourceCardProps = {
  resource: SearchResult;
  campus?: string;
  onOpen: (download?: boolean) => void;
};

export function ResourceCard({ resource, campus, onOpen }: ResourceCardProps) {
  const [bookmarked, setBookmarked] = useState(resource.is_bookmarked);
  const [voted, setVoted] = useState(resource.has_voted_helpful);
  const [helpful, setHelpful] = useState(resource.helpful_count);
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState("");

  async function toggle(kind: "vote" | "bookmark") {
    setPending(true);
    setFailure("");
    try {
      if (kind === "bookmark") {
        const result = await api.bookmark(resource.id, !bookmarked);
        setBookmarked(result.bookmarked);
      } else {
        const result = await api.helpful(resource.id, !voted);
        setVoted(result.has_voted_helpful);
        setHelpful(result.helpful_count);
      }
    } catch (error) {
      setFailure(errorMessage(error));
    } finally {
      setPending(false);
    }
  }

  return (
    <article className={styles.card}>
      <p className={styles.meta}>
        <span className={styles.code}>{resource.course_code}</span>
        <span className={styles.separator} aria-hidden="true">
          •
        </span>
        <span>{termLabel(resource.term_season, resource.term_year)}</span>
        <span className={styles.separator} aria-hidden="true">
          •
        </span>
        <span>{resource.resource_type_name}</span>
        <span className={styles.separator} aria-hidden="true">
          •
        </span>
        <span>{resource.content_kind === "link" ? "Link" : resource.file_formats.map((format) => format.toUpperCase()).join(", ")}</span>
        {resource.total_bytes > 0 ? <><span className={styles.separator} aria-hidden="true">•</span>
          <span>{formatBytes(resource.total_bytes)}</span></> : null}
      </p>

      <h2 className={styles.title}>
        <button
          type="button"
          className={styles.titleButton}
          onClick={() => onOpen()}
          aria-haspopup="dialog"
        >
          {resource.title}
        </button>
      </h2>

      <p className={styles.byline}>
        {resource.instructor_name ?? "Unknown instructor"}
        <span className={styles.bylineSeparator} aria-hidden="true">
          /
        </span>
        Uploaded by {resource.uploader_year_tag ?? resource.uploader_name}
        <span className={styles.bylineSeparator} aria-hidden="true">
          /
        </span>
        {resource.school_abbreviation}
      </p>

      <div className={styles.footer}>
        <span className={styles.campus}>{campus}</span>
        <div className={styles.actions}>
          <button className={styles.action} type="button" aria-pressed={voted}
            disabled={pending} onClick={() => void toggle("vote")}>
            Helpful ({helpful})
          </button>
          <button className={styles.action} type="button" aria-pressed={bookmarked}
            disabled={pending} onClick={() => void toggle("bookmark")}>
            {bookmarked ? "Bookmarked" : "Bookmark"}
          </button>
          <button className={`${styles.action} ${styles.download}`} type="button"
            aria-haspopup="dialog" onClick={() => onOpen(true)}>
            {resource.content_kind === "link" ? "Open link" : "Download"}
          </button>
        </div>
      </div>
      {failure ? <p className={formStyles.error} role="alert">{failure}</p> : null}
    </article>
  );
}
