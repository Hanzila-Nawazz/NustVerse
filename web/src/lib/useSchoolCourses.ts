import { useEffect, useState } from "react";
import { api, errorMessage } from "./api";
import type { Course } from "./api-types";
import { listCatalogue } from "./catalogue";
import { looksLikeId } from "./schoolParam";

const none: Course[] = [];

/**
 * Courses of one school, plus the selected course when it sits outside that school.
 * The archive has over 3,000 courses, so pages never load the full list.
 */
export function useSchoolCourses(schoolId: string, courseId = "") {
  const [list, setList] = useState<{ school: string; items: Course[]; error?: string }>();
  const [single, setSingle] = useState<Course>();
  const school = looksLikeId(schoolId) ? schoolId : "";
  const current = list?.school === school ? list : undefined;
  const items = current?.items ?? none;
  const loading = Boolean(school && !current);
  const missing = looksLikeId(courseId) && !loading && single?.id !== courseId &&
    !items.some((item) => item.id === courseId) ? courseId : "";

  useEffect(() => {
    if (!school) return;
    const controller = new AbortController();
    listCatalogue("courses", { school_id: school }, controller.signal)
      .then((found) => { if (!controller.signal.aborted) setList({ school, items: found }); })
      .catch((error) => { if (!controller.signal.aborted) setList({ school, items: none, error: errorMessage(error) }); });
    return () => controller.abort();
  }, [school]);

  useEffect(() => {
    if (!missing) return;
    const controller = new AbortController();
    // An unknown course id simply leaves the picker empty.
    api.course(missing, controller.signal)
      .then((course) => { if (!controller.signal.aborted) setSingle(course); }).catch(() => undefined);
    return () => controller.abort();
  }, [missing]);

  const courses = single && single.id === courseId && !items.some((item) => item.id === courseId) ? [...items, single] : items;
  return { courses, loading, error: current?.error ?? "" };
}
