"use client";

import Link from "next/link";
import { useState } from "react";
import { api, errorMessage } from "@/lib/api";
import { useAllowed } from "@/lib/staffSession";
import type { SearchResult } from "@/lib/api-types";
import { termLabel } from "@/lib/archive";
import { courseLabel, NO_CODE } from "@/lib/courseLabel";
import { openFromRow } from "@/lib/pointer";
import { formatBytes } from "@/lib/validation";
import { Icon } from "@/components/ui/Icon";
import { surface } from "@/components/surface/Surface";
import styles from "./ResourceCard.module.css";

type ResourceCardProps = {
  resource: SearchResult;
  headingLevel?: 2 | 4;
  campus?: string;
  /** Hide the course code and school, for lists on the course page. */
  inCourse?: boolean;
  onOpen: (download?: boolean) => void;
};

/** Short file-type mark shown at the start of each row. */
export function FileMark({ format }: { format: string }) {
  const label = format === "link" ? "URL" : format.toUpperCase();
  return <span className={styles.mark} data-explain="browse.fileMark" data-format={format} aria-hidden="true">{label}</span>;
}

/** One archive file as a plain row: mark, code, title, details and actions. */
export function ResourceCard({ resource, campus, onOpen, headingLevel = 2, inCourse }: ResourceCardProps) {
  const Heading = headingLevel === 4 ? "h4" : "h2";
  const [bookmarked, setBookmarked] = useState(resource.is_bookmarked);
  const [voted, setVoted] = useState(resource.has_voted_helpful);
  const [helpful, setHelpful] = useState(resource.helpful_count);
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState("");
  const link = resource.content_kind === "link";
  // Adding a vote or bookmark is a browse edit; taking one back is a browse remove.
  const canAdd = useAllowed("browse", "edit");
  const canTakeBack = useAllowed("browse", "remove");
  const format = link ? "link" : resource.file_formats[0] ?? "pdf";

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

  const details = [
    resource.resource_type_name,
    termLabel(resource.term_season, resource.term_year),
    link ? "Link" : resource.file_formats.map((item) => item.toUpperCase()).join(", "),
    !link && resource.total_bytes > 0 ? formatBytes(resource.total_bytes) : "",
  ].filter(Boolean);

  const course = courseLabel({ code: resource.course_code, title: resource.course_title });

  return (
    <article className={styles.row} data-explain="browse.row" onClick={(event) => openFromRow(event, () => onOpen())}>
      <FileMark format={format} />
      <div className={styles.main}>
        <Heading className={styles.heading}>
          {inCourse ? null : (
            <>
              <Link className={course.code ? styles.code : styles.codeTitle} data-explain="browse.courseLink" href={`/courses/${resource.course_id}`}>
                {course.code ?? course.title}
              </Link>
              {course.code ? null : <span className={styles.noCode} data-explain="browse.noCode">{NO_CODE}</span>}
            </>
          )}
          <button type="button" className={styles.title} data-explain="browse.openTitle" onClick={() => onOpen()} aria-haspopup="dialog">
            {resource.title}
          </button>
        </Heading>
        <p className={styles.details} data-explain="browse.details">{details.join(" · ")}</p>
        <p className={styles.people} data-explain="browse.people">
          {inCourse ? null : <>{[resource.school_abbreviation, campus].filter(Boolean).join(", ")}<span aria-hidden="true"> · </span></>}
          {resource.instructor_name ?? "Unknown instructor"}
          <span aria-hidden="true"> · </span>
          Uploaded by <Link data-explain="browse.uploader" href={`/users/${resource.uploader_id}`}>{resource.uploader_name}</Link>
          {resource.uploader_year_tag ? ` (${resource.uploader_year_tag})` : ""}
        </p>
        {failure ? <p className={surface.error} data-explain="browse.actionError" role="alert">{failure}</p> : null}
      </div>
      <div className={styles.actions}>
        <button className={surface.iconButton} data-explain="browse.helpful" type="button" aria-pressed={voted} disabled={pending || !(voted ? canTakeBack : canAdd)}
          aria-label={`${voted ? "Remove helpful vote" : "Mark as helpful"}, ${helpful} helpful`}
          title="Helpful" onClick={() => void toggle("vote")}>
          <Icon name="heart" size={18} /> <span aria-hidden="true">{helpful}</span>
        </button>
        <button className={surface.iconButton} data-explain="browse.bookmark" type="button" aria-pressed={bookmarked} disabled={pending || !(bookmarked ? canTakeBack : canAdd)}
          aria-label={bookmarked ? "Remove bookmark" : "Bookmark"} title={bookmarked ? "Bookmarked" : "Bookmark"}
          onClick={() => void toggle("bookmark")}>
          <Icon name="bookmark" size={18} />
        </button>
        <button className={`${surface.primary} ${surface.small}`} data-explain={link ? "browse.openLink" : "browse.download"} type="button" aria-haspopup="dialog"
          onClick={() => onOpen(true)}>
          {link ? "Open link" : "Download"}
        </button>
      </div>
    </article>
  );
}
