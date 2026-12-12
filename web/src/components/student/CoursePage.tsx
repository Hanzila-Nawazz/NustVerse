"use client";

import { useEffect, useState } from "react";
import { PageHeader } from "@/components/PageHeader";
import { ResourceList } from "@/components/browse/ResourceList";
import { api, errorMessage } from "@/lib/api";
import { listCatalogue } from "@/lib/catalogue";
import type { CourseDetail, Offering, Page, SearchResult } from "@/lib/api-types";
import { groupCourseMaterials } from "@/lib/student";
import formStyles from "@/components/ui/form.module.css";
import { Skeleton } from "@/components/ui/Skeleton";
import { StudentPager } from "./StudentPager";
import styles from "./StudentPage.module.css";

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
    api.course(id, signal).then(setCourse).catch((error) => {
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
  const terms = groupCourseMaterials(offerings ?? [], active?.result?.items ?? []);
  const followControls = course ? (
    <div className={styles.follow}>
      <button type="button" className={`${formStyles.button} ${following ? formStyles.secondary : formStyles.primary}`} aria-pressed={following}
        disabled={following === undefined || pending} onClick={() => void toggleFollow()}>
        {following ? "Unfollow course" : "Follow course"}
      </button>
      {following === undefined && !followError ? <span className={styles.muted} role="status">Checking follow status…</span> : null}
      {followError ? <p className={formStyles.error} role="alert">{followError}</p> : null}
    </div>
  ) : undefined;

  return (
    <>
      <PageHeader eyebrow={course?.code ?? "Catalogue"} title={course?.title ?? "Course"}
        lead={course?.school_abbreviation ?? "Course offerings and resources"} actions={followControls}>
        {course?.aliases.length ? <p className={styles.aliases}>Also listed as {course.aliases.map((item) => item.alias).join(", ")}</p> : null}
        {terms.length > 1 ? (
          <nav className={styles.termNav} aria-label="Terms on this page">
            <ul>
              {terms.map(({ label }, index) => (
                <li key={label}><a href={`#course-term-${index}`}>{label}</a></li>
              ))}
            </ul>
          </nav>
        ) : null}
      </PageHeader>
      <div className={`container ${styles.body}`}>
        {!course ? (failure ? <p role="alert" className={formStyles.error}>{failure}</p>
          : <Skeleton label="Loading course…" variant="cards" count={4} />) : (
          <>
            {!offerings && !offeringError ? <Skeleton label="Loading offerings…" variant="lines" count={2} /> : null}
            {offeringError ? <p className={formStyles.error} role="alert">{offeringError}</p> : null}
            {!active ? <Skeleton label="Loading course resources…" variant="cards" count={4} /> : null}
            {active?.error ? <p className={formStyles.error} role="alert">{active.error}</p> : null}
            {offerings?.length === 0 ? <p className={styles.note}>No offerings are listed for this course.</p> : null}
            {active?.result?.items.length === 0 ? <p className={styles.note}>No published resources on this page.</p> : null}
            {terms.map(({ label, instructors, types }, index) => (
              <section className={`${styles.term} reveal`} key={label} aria-labelledby={`course-term-${index}`}
                style={{ ["--i" as string]: Math.min(index, 5) }}>
                <div className={styles.termHead}>
                  <h2 id={`course-term-${index}`}>{label}</h2>
                  {instructors.size ? <p>{[...instructors].join(" / ")}</p> : null}
                </div>
                {[...types].map(([type, resources]) => (
                  <div className={styles.group} key={type}>
                    <h3>{type} <span className={styles.groupCount} aria-hidden="true">{resources.length}</span></h3>
                    <ResourceList resources={resources} headingLevel={4} />
                  </div>
                ))}
                {!types.size && active?.result?.items.length ? <p className={styles.muted}>No resources for this term on this page.</p> : null}
              </section>
            ))}
            {active?.result ? <StudentPager page={page} more={active.result.pagination.has_more}
              onPage={setPage} label="Course resource pages" /> : null}
          </>
        )}
      </div>
    </>
  );
}
