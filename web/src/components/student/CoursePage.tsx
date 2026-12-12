"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ResourceList } from "@/components/browse/ResourceList";
import { Card, PageFrame, surface } from "@/components/surface/Surface";
import { Skeleton } from "@/components/ui/Skeleton";
import { api, errorMessage } from "@/lib/api";
import { listCatalogue } from "@/lib/catalogue";
import { shortCampusName } from "@/lib/campus";
import { courseLabel, NO_CODE } from "@/lib/courseLabel";
import type { CourseDetail, Offering, Page, SearchResult } from "@/lib/api-types";
import { groupCourseMaterials } from "@/lib/student";
import { IfAllowed } from "@/lib/staffSession";
import styles from "./CoursePage.module.css";

const seasonOrder: Record<string, number> = { spring: 1, summer: 2, fall: 3, autumn: 3, winter: 4 };

/** Sort key for labels like "Fall 2026"; unknown terms go last. */
function termRank(label: string) {
  const match = /^(\w+)\s+(\d{4})$/.exec(label);
  return match ? Number(match[2]) * 10 + (seasonOrder[match[1].toLowerCase()] ?? 0) : -1;
}

async function followsCourse(id: string, signal: AbortSignal) {
  for (let page = 1; page <= 500; page += 1) {
    const { items, pagination } = await api.courseFollows(page, signal);
    if (items.some((item) => item.course_id === id)) return true;
    if (!pagination.has_more) break;
  }
  return false;
}

export function CoursePage({ id }: { id: string }) {
  const [course, setCourse] = useState<CourseDetail>();
  const [campus, setCampus] = useState<string>();
  const [offerings, setOfferings] = useState<Offering[]>();
  const [failure, setFailure] = useState("");
  const [offeringError, setOfferingError] = useState("");
  const [following, setFollowing] = useState<boolean>();
  const [followError, setFollowError] = useState("");
  const [pending, setPending] = useState(false);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState<{ page: number; result?: Page<SearchResult>; error?: string }>();

  useEffect(() => {
    const controller = new AbortController();
    const signal = controller.signal;
    api.course(id, signal).then((detail) => {
      setCourse(detail);
      // Campus name for the header; cached lists, so this is cheap.
      Promise.all([listCatalogue("schools", {}, signal), listCatalogue("campuses", {}, signal)]).then(([schools, campuses]) => {
        const school = schools.find((item) => item.id === detail.school_id);
        const name = campuses.find((item) => item.id === school?.campus_id)?.name;
        if (!signal.aborted && name) setCampus(shortCampusName(name));
      }).catch(() => undefined);
    }).catch((error) => {
      if (!signal.aborted) setFailure(errorMessage(error));
    });
    listCatalogue("offerings", { course_id: id }, signal).then(setOfferings).catch((error) => {
      if (!signal.aborted) setOfferingError(errorMessage(error));
    });
    followsCourse(id, signal).then((value) => {
      if (!signal.aborted) setFollowing(value);
    }).catch((error) => {
      if (!signal.aborted) setFollowError(errorMessage(error));
    });
    return () => controller.abort();
  }, [id]);

  useEffect(() => {
    const controller = new AbortController();
    api.search({ course_id: id, sort: "newest", page }, controller.signal).then((result) => {
      if (!controller.signal.aborted) setSearch({ page, result });
    }).catch((error) => {
      if (!controller.signal.aborted) setSearch({ page, error: errorMessage(error) });
    });
    return () => controller.abort();
  }, [id, page]);

  async function toggleFollow() {
    setPending(true);
    setFollowError("");
    try {
      setFollowing((await api.followCourse(id, !following)).following);
    } catch (error) {
      setFollowError(errorMessage(error));
    } finally {
      setPending(false);
    }
  }

  const active = search?.page === page ? search : undefined;
  const items = active?.result?.items ?? [];
  const terms = groupCourseMaterials(offerings ?? [], items).sort((a, b) => termRank(b.label) - termRank(a.label));
  const withFiles = terms.filter((term) => term.types.size > 0);
  const more = active?.result?.pagination.has_more ?? false;

  const follow = course ? (
    <button type="button" className={following ? surface.secondary : surface.primary} data-explain="course.follow" aria-pressed={following}
      disabled={following === undefined || pending} onClick={() => void toggleFollow()}>
      {following === undefined ? "Checking…" : following ? "Following" : "Follow course"}
    </button>
  ) : undefined;

  return (
    <PageFrame>
      <Card icon="book" level={1} index={0} actions={follow} explain="course.header"
        title={course ? (courseLabel(course).code
          ? <><span className={styles.code}>{course.code}</span>{course.title}</>
          : <>{course.title}<span className={styles.noCode}>{NO_CODE}</span></>) : failure ? "Course" : "Loading course"}
        sub={course ? [course.school_abbreviation, campus].filter(Boolean).join(" · ") : "Course offerings and files"}>
        {failure ? <p className={surface.error} data-explain="course.error" role="alert">{failure}</p> : null}
        {followError ? <p className={surface.error} data-explain="course.followError" role="alert">{followError}</p> : null}
        {course?.aliases.length ? <p className={surface.muted} data-explain="course.aliases">Also listed as {course.aliases.map((item) => item.alias).join(", ")}</p> : null}
        {withFiles.length > 1 ? (
          <nav className={styles.termNav} data-explain="course.jump" aria-label="Terms on this page">
            <span className={styles.termNavLabel}>Jump to</span>
            {withFiles.map(({ label }, index) => (
              <a key={label} href={`#course-term-${index}`}>{label}</a>
            ))}
          </nav>
        ) : null}
      </Card>

      {course ? (
        <div className={styles.columns}>
          <Card icon="file" index={1} title={`${items.length} ${items.length === 1 ? "file" : "files"}${more || page > 1 ? ` on page ${page}` : ""}`}
            sub="Grouped by term and material type, newest first" explain="course.files">
            {!active ? <Skeleton label="Loading course resources…" variant="lines" count={5} /> : null}
            {active?.error ? <p className={surface.error} data-explain="course.error" role="alert">{active.error}</p> : null}
            {active?.result && !items.length ? (
              <div className={surface.empty} data-explain="course.empty">
                <h2>No files yet</h2>
                <p>Nothing has been published for this course on this page. Be the first to share a paper or notes.</p>
                <IfAllowed area="upload" action="edit"><Link className={surface.secondary} data-explain="course.upload" href="/contribute">Upload material</Link></IfAllowed>
              </div>
            ) : null}
            {withFiles.map(({ label, instructors, types }, index) => (
              <section className={styles.term} data-explain="course.term" key={label} aria-labelledby={`course-term-${index}`}>
                <div className={styles.termHead}>
                  <h2 id={`course-term-${index}`}>{label}</h2>
                  {instructors.size ? <p data-explain="course.termInstructors">{[...instructors].join(", ")}</p> : null}
                </div>
                {[...types].map(([type, resources]) => (
                  <div className={styles.group} data-explain="course.group" key={type}>
                    <h3>{type} <span className={styles.count} data-explain="course.groupCount">{resources.length}</span></h3>
                    <ResourceList resources={resources} headingLevel={4} inCourse />
                  </div>
                ))}
              </section>
            ))}
            {active?.result && (page > 1 || more) ? (
              <nav className={styles.pager} data-explain="course.pages" aria-label="Course resource pages">
                <button type="button" className={`${surface.secondary} ${surface.small}`} data-explain="pager.previous" disabled={page === 1}
                  onClick={() => setPage(page - 1)}>Previous</button>
                <span aria-current="page" data-explain="pager.page">Page {page}</span>
                <button type="button" className={`${surface.secondary} ${surface.small}`} data-explain="pager.next" disabled={!more || page >= 500}
                  onClick={() => setPage(page + 1)}>Next</button>
              </nav>
            ) : null}
          </Card>

          <Card icon="clock" index={2} title="Offerings" sub="Terms and instructors on record" as="aside" id="course-offerings" explain="course.offerings">
            {!offerings && !offeringError ? <Skeleton label="Loading offerings…" variant="lines" count={3} /> : null}
            {offeringError ? <p className={surface.error} data-explain="course.error" role="alert">{offeringError}</p> : null}
            {offerings?.length === 0 ? <p className={surface.muted} data-explain="course.noOfferings">No offerings are listed for this course.</p> : null}
            {terms.length && offerings?.length ? (
              <ul className={`${surface.rows} ${styles.offerings}`}>
                {terms.map(({ label, instructors, types }) => (
                  <li key={label} data-explain="course.offering">
                    <span className={styles.offeringTerm}>{label}</span>
                    <span className={styles.offeringPeople}>{[...instructors].join(", ") || "Unknown instructor"}</span>
                    <span className={styles.offeringCount} data-explain="course.offeringCount">
                      {[...types.values()].reduce((sum, list) => sum + list.length, 0) || ""}
                    </span>
                  </li>
                ))}
              </ul>
            ) : null}
            <div className={styles.sideFoot} data-explain="course.sideUpload">
              <p className={surface.muted}>Have a paper or notes from this course?</p>
              <IfAllowed area="upload" action="edit"><Link className={`${surface.primary} ${surface.small}`} data-explain="course.upload" href="/contribute">Upload material</Link></IfAllowed>
            </div>
          </Card>
        </div>
      ) : !failure ? <Skeleton label="Loading course…" variant="lines" count={6} /> : null}
    </PageFrame>
  );
}
