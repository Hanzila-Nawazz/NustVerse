"use client";

import { useEffect, useState } from "react";
import { PageHeader } from "@/components/PageHeader";
import { ResourceList } from "@/components/browse/ResourceList";
import { api, errorMessage } from "@/lib/api";
import { listCatalogue } from "@/lib/catalogue";
import type { CourseDetail, Offering, Page, SearchResult } from "@/lib/api-types";
import { groupCourseMaterials } from "@/lib/student";
import formStyles from "@/components/ui/form.module.css";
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
  return (
    <>
      <PageHeader eyebrow={course?.code ?? "Catalogue"} title={course?.title ?? "Course"}
        lead={course?.school_abbreviation ?? "Course offerings and resources"} />
      <div className={`container ${styles.body}`}>
        {!course ? <p role={failure ? "alert" : "status"} className={failure ? formStyles.error : formStyles.feedback}>
          {failure || "Loading course…"}
        </p> : (
          <>
            {course.aliases.length ? <p>Also listed as {course.aliases.map((item) => item.alias).join(", ")}</p> : null}
            <div className={formStyles.actions}>
              <button type="button" className={`${formStyles.button} ${formStyles.primary}`} aria-pressed={following}
                disabled={following === undefined || pending} onClick={() => void toggleFollow()}>
                {following ? "Unfollow course" : "Follow course"}
              </button>
              {following === undefined && !followError ? <span role="status">Checking follow status…</span> : null}
              {followError ? <p className={formStyles.error} role="alert">{followError}</p> : null}
            </div>
            {!offerings && !offeringError ? <p role="status">Loading offerings…</p> : null}
            {offeringError ? <p className={formStyles.error} role="alert">{offeringError}</p> : null}
            {!active ? <p role="status">Loading course resources…</p> : null}
            {active?.error ? <p className={formStyles.error} role="alert">{active.error}</p> : null}
            {offerings?.length === 0 ? <p>No offerings are listed for this course.</p> : null}
            {active?.result?.items.length === 0 ? <p>No published resources on this page.</p> : null}
            {terms.map(({ label, instructors, types }, index) => (
              <section className={styles.term} key={label} aria-labelledby={`course-term-${index}`}>
                <h2 id={`course-term-${index}`}>{label}</h2>
                {instructors.size ? <p>{[...instructors].join(" / ")}</p> : null}
                {[...types].map(([type, resources]) => (
                  <div className={styles.group} key={type}>
                    <h3>{type}</h3>
                    <ResourceList resources={resources} headingLevel={4} />
                  </div>
                ))}
                {!types.size && active?.result?.items.length ? <p>No resources for this term on this page.</p> : null}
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
