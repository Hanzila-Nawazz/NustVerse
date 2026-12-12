"use client";

import Link from "next/link";
import { useState } from "react";
import { api, errorMessage } from "@/lib/api";
import type { SearchResult } from "@/lib/api-types";
import { termLabel } from "@/lib/archive";
import formStyles from "@/components/ui/form.module.css";
import { tilt } from "@/components/motion/tilt";
import { FileBadge } from "@/components/ui/FileBadge";
import { Icon } from "@/components/ui/Icon";
import { hueStyle } from "@/lib/school";
import styles from "./ResourceCard.module.css";
import { formatBytes } from "@/lib/validation";

type ResourceCardProps = {
  resource: SearchResult;
  headingLevel?: 2 | 4;
  campus?: string;
  onOpen: (download?: boolean) => void;
};

export function ResourceCard({ resource, campus, onOpen, headingLevel = 2 }: ResourceCardProps) {
  const Heading = headingLevel === 4 ? "h4" : "h2";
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
    <article className={`${styles.card} hue`} style={hueStyle(resource.school_abbreviation)} {...tilt}>
      <div className={styles.top}>
        <FileBadge format={resource.content_kind === "link" ? "link" : resource.file_formats[0] ?? "pdf"} />
        <div className={styles.topText}>
          <p className={styles.chips}>
            <Link className={styles.code} href={`/courses/${resource.course_id}`}>{resource.course_code}</Link>
            <span className={styles.school}>{resource.school_abbreviation}</span>
          </p>
          <p className={styles.meta}>
            <span>{resource.resource_type_name}</span>
            <span className={styles.separator} aria-hidden="true">·</span>
            <span>{termLabel(resource.term_season, resource.term_year)}</span>
            <span className={styles.separator} aria-hidden="true">·</span>
            <span>{resource.content_kind === "link" ? "Link" : resource.file_formats.map((format) => format.toUpperCase()).join(", ")}</span>
            {resource.total_bytes > 0 ? <><span className={styles.separator} aria-hidden="true">·</span>
              <span>{formatBytes(resource.total_bytes)}</span></> : null}
          </p>
        </div>
      </div>

      <Heading className={styles.title}>
        <button
          type="button"
          className={styles.titleButton}
          onClick={() => onOpen()}
          aria-haspopup="dialog"
        >
          {resource.title}
        </button>
      </Heading>

      <p className={styles.byline}>
        {resource.instructor_name ?? "Unknown instructor"}
        <span className={styles.bylineSeparator} aria-hidden="true">
          /
        </span>
        Uploaded by <Link href={`/users/${resource.uploader_id}`}>{resource.uploader_name}</Link>
        {resource.uploader_year_tag ? ` (${resource.uploader_year_tag})` : ""}
      </p>

      <div className={styles.footer}>
        <span className={styles.campus}>{campus}</span>
        <div className={styles.actions}>
          <button className={styles.action} type="button" aria-pressed={voted}
            disabled={pending} onClick={() => void toggle("vote")}>
            <Icon name="heart" size={16} /> Helpful ({helpful})
          </button>
          <button className={styles.action} type="button" aria-pressed={bookmarked}
            disabled={pending} onClick={() => void toggle("bookmark")}>
            <Icon name="bookmark" size={16} /> {bookmarked ? "Bookmarked" : "Bookmark"}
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
