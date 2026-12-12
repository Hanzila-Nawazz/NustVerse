"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { api, errorMessage } from "@/lib/api";
import { listCatalogue } from "@/lib/catalogue";
import { shortCampusName } from "@/lib/campus";
import type { Page, SearchResult } from "@/lib/api-types";
import { isSortKey, pageList } from "@/lib/archive";
import { looksLikeId, resolveSchool } from "@/lib/schoolParam";
import { useSchoolCourses } from "@/lib/useSchoolCourses";
import { CatalogueRequestForm } from "@/components/contribute/CatalogueRequestForm";
import { Card, PageFrame, surface } from "@/components/surface/Surface";
import { Skeleton } from "@/components/ui/Skeleton";
import { ALL_SCHOOLS, BrowseFilters, filterKeys, type BrowseCatalogue, type BrowseFilterValues } from "./BrowseFilters";
import { BrowseToolbar } from "./BrowseToolbar";
import { ResourceList } from "./ResourceList";
import { IfAllowed } from "@/lib/staffSession";
import styles from "@/app/(site)/browse/browse.module.css";

const searchKeys = {
  school: "school_id", programme: "programme_id", course: "course_id",
  instructor: "instructor_id", term: "term_id", type: "type_id", format: "format",
} as const;

const sortNames = { newest: "Newest first", helpful: "Most helpful first", relevance: "Best match first" } as const;

async function browseCatalogue(signal: AbortSignal): Promise<BrowseCatalogue> {
  const [campuses, schools, programmes, instructors, terms, types] = await Promise.all([
    listCatalogue("campuses", {}, signal), listCatalogue("schools", {}, signal),
    listCatalogue("programmes", {}, signal), listCatalogue("instructors", {}, signal),
    listCatalogue("terms", {}, signal), listCatalogue("resource-types", {}, signal),
  ]);
  return {
    campuses: campuses.map(({ id, name }) => ({ id, name: shortCampusName(name) })),
    schools, programmes, instructors, terms, types,
  };
}

export function BrowseResults({ query }: { query: string }) {
  const [search, setSearch] = useState<{ query: string; result?: Page<SearchResult>; error?: string }>();
  const [catalogue, setCatalogue] = useState<BrowseCatalogue>();
  const [filtersError, setFiltersError] = useState("");
  const [searchRevision, setSearchRevision] = useState(0);
  // The signed-in student's school and campus, used when the URL names no filter.
  const [home, setHome] = useState<{ school?: string; campus?: string }>();
  const router = useRouter();
  const params = new URLSearchParams(query);
  const q = (params.get("q") ?? "").trim().slice(0, 200);
  const sortValue = params.get("sort") ?? "";
  const sort = isSortKey(sortValue) ? sortValue : q ? "relevance" : "newest";
  const pageValue = params.get("page") ?? "";
  const page = /^\d+$/.test(pageValue) ? Math.min(500, Math.max(1, Number(pageValue))) : 1;

  const shown: BrowseFilterValues = {};
  for (const key of filterKeys) {
    const value = params.get(key);
    if (value) shown[key] = value;
  }
  const useHome = !q && !Object.keys(shown).length;
  // A school from a link may be an id or an abbreviation (SEECS). It is resolved against
  // the school list before searching; a value that matches nothing is not searched for.
  const linkedSchool = shown.school && shown.school !== ALL_SCHOOLS ? shown.school : "";
  const resolvedSchool = linkedSchool && catalogue ? resolveSchool(linkedSchool, catalogue.schools, shown.campus) : undefined;
  const unknownSchool = Boolean(linkedSchool && catalogue && !resolvedSchool);
  if (linkedSchool) {
    if (resolvedSchool) shown.school = resolvedSchool;
    else if (unknownSchool || (filtersError && !looksLikeId(linkedSchool))) shown.school = ALL_SCHOOLS;
  }
  if (useHome && home?.school) {
    shown.school = home.school;
    if (home.campus) shown.campus = home.campus;
  }
  const waiting = (useHome && !home) || Boolean(linkedSchool && !catalogue && !filtersError);

  const courseList = useSchoolCourses(shown.school ?? "", shown.course);

  const searchParams = new URLSearchParams({ q, sort, page: String(page) });
  for (const [key, apiKey] of Object.entries(searchKeys)) {
    const value = shown[key as keyof typeof searchKeys];
    if (value && value !== ALL_SCHOOLS) searchParams.set(apiKey, value);
  }
  const searchQuery = searchParams.toString();
  const activeSearch = search?.query === searchQuery ? search : undefined;
  const result = activeSearch?.result;
  const searchError = activeSearch?.error;

  useEffect(() => {
    const controller = new AbortController();
    browseCatalogue(controller.signal).then(setCatalogue).catch((error) => {
      if (!controller.signal.aborted) setFiltersError(errorMessage(error));
    });
    return () => controller.abort();
  }, []);

  // Drop a school the archive does not know, so later filter changes do not carry it.
  useEffect(() => {
    if (!unknownSchool) return;
    const next = new URLSearchParams(query);
    next.set("school", ALL_SCHOOLS);
    next.delete("page");
    router.replace(`/browse?${next}`);
  }, [unknownSchool, query, router]);

  useEffect(() => {
    if (!useHome || home) return;
    const controller = new AbortController();
    api.profile(controller.signal)
      .then((profile) => setHome({ school: profile.school_id, campus: profile.campus_id }))
      .catch(() => { if (!controller.signal.aborted) setHome({}); });
    return () => controller.abort();
  }, [useHome, home]);

  useEffect(() => {
    if (waiting) return;
    const controller = new AbortController();
    api.search(Object.fromEntries(new URLSearchParams(searchQuery)), controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setSearch({ query: searchQuery, result });
      }).catch((error) => {
        if (!controller.signal.aborted) setSearch((previous) => ({
          query: searchQuery,
          result: previous?.query === searchQuery ? previous.result : undefined,
          error: errorMessage(error),
        }));
      });
    return () => controller.abort();
  }, [searchQuery, searchRevision, waiting]);

  const pagination = result?.pagination;
  const start = pagination ? (pagination.page - 1) * pagination.per_page : 0;
  const count = pagination?.total ?? (pagination && !pagination.has_more &&
    (pagination.page === 1 || result.items.length > 0) ? start + result.items.length : undefined);
  const last = count === undefined || !pagination ? null : Math.max(1, Math.ceil(count / pagination.per_page));
  function pageHref(target: number) {
    const next = new URLSearchParams(query);
    for (const [key, value] of Object.entries(shown)) if (!next.has(key)) next.set(key, value);
    next.set("page", String(target));
    return `/browse?${next}`;
  }
  const pending = waiting || (!result && !searchError);

  const school = catalogue?.schools.find((item) => item.id === shown.school);
  const campus = catalogue?.campuses.find((item) => item.id === (school?.campus_id ?? shown.campus));
  const course = courseList.courses.find((item) => item.id === shown.course);
  const scope = [course?.code, school?.abbreviation ?? (shown.school === ALL_SCHOOLS || !shown.school ? "All schools" : ""),
    campus?.name, sortNames[sort]].filter(Boolean).join(" · ");
  const heading = count !== undefined ? `${count} ${count === 1 ? "file" : "files"}` : pending ? "Loading files" : "Files";

  return (
    <PageFrame>
      <Card icon="search" level={1} title="Browse the archive" index={0}
        sub="Past papers, lab manuals, notes and slides, filed by course and term." className={styles.searchCard}
        explain="browse.search">
        <BrowseToolbar key={query} q={q} sort={sort} filters={shown} pending={pending} />
        {catalogue ? (
          <BrowseFilters key={`${query}|${shown.school ?? ""}`} catalogue={catalogue} courses={courseList.courses}
            coursesLoading={courseList.loading} selected={shown} query={query} pending={pending} />
        ) : filtersError ? <p className={`${surface.error} ${styles.filterNote}`} data-explain="browse.filtersError" role="alert">{filtersError}</p>
          : <Skeleton label="Loading filters…" variant="lines" count={1} className={styles.filterSkeleton} />}
        {courseList.error ? <p className={`${surface.error} ${styles.filterNote}`} data-explain="browse.filtersError" role="alert">{courseList.error}</p> : null}
      </Card>

      <Card icon="file" title={<span aria-live="polite" data-explain="browse.count">{heading}</span>}
        sub={<span data-explain="browse.scope">{scope}</span>} index={1} className={styles.results} explain="browse.results">
        {pending ? <Skeleton label="Loading resources…" variant="lines" count={6} /> : null}
        {searchError ? <p className={surface.error} data-explain="browse.error" role="alert">{searchError}</p> : null}
        {result ? (
          <ResourceList resources={result.items} schools={catalogue?.schools ?? []} campuses={catalogue?.campuses ?? []}
            onResourceHidden={() => setSearchRevision((previous) => previous + 1)} />
        ) : null}
        {result?.items.length === 0 ? (
          <div className={surface.empty} data-explain="browse.empty">
            <h2>Nothing matches these filters</h2>
            <p>Try another course code, check the term, or clear the filters and search again.</p>
            <Link className={surface.secondary} data-explain="browse.emptyClear" href={`/browse?school=${ALL_SCHOOLS}`}>Clear filters</Link>
          </div>
        ) : null}
        {pagination && (result.items.length > 0 || page > 1) ? (
          <nav className={styles.pagination} data-explain="browse.pages" aria-label="Browse results pages">
            <p className={styles.showing} data-explain="browse.showing">
              {result.items.length ? `Showing ${start + 1} to ${start + result.items.length}` : "No results on this page"}
              {count !== undefined ? ` of ${count}` : ""}
            </p>
            <div className={styles.pager}>
              {page > 1 ? <Link className={`${surface.secondary} ${surface.small}`} data-explain="browse.previous" href={pageHref(page - 1)}>Previous</Link>
                : <span className={`${surface.secondary} ${surface.small} ${styles.off}`} data-explain="browse.previous" aria-disabled="true">Previous</span>}
              {pagination.total !== undefined && last ? (
                <>
                  <span className={styles.pageCount} data-explain="browse.pageCount">Page {page} of {last}</span>
                  {pageList(page, last).map((item, index) => item === "gap"
                    ? <span key={`gap-${index}`} className={styles.pageGap} aria-hidden="true">…</span>
                    : item === page
                      ? <span key={item} className={`${styles.pageNumber} ${styles.current}`} data-explain="browse.pageCurrent" aria-current="page">{item}</span>
                      : <Link key={item} className={styles.pageNumber} data-explain="browse.pageNumber" href={pageHref(item)} aria-label={`Page ${item}`}>{item}</Link>)}
                </>
              ) : <span className={styles.pageNumber} data-explain="browse.pageCurrent" aria-current="page">{page}{last ? ` / ${last}` : ""}</span>}
              {pagination.has_more && page < 500
                ? <Link className={`${surface.secondary} ${surface.small}`} data-explain="browse.next" href={pageHref(page + 1)}>Next</Link>
                : <span className={`${surface.secondary} ${surface.small} ${styles.off}`} data-explain="browse.next" aria-disabled="true">Next</span>}
            </div>
          </nav>
        ) : null}
      </Card>
      {result?.items.length === 0 ? <IfAllowed area="upload" action="edit"><CatalogueRequestForm initialName={q} /></IfAllowed> : null}
    </PageFrame>
  );
}
