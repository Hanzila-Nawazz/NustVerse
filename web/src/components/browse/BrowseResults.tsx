"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { api, errorMessage } from "@/lib/api";
import { listCatalogue } from "@/lib/catalogue";
import type { Option, Page, School, SearchResult } from "@/lib/api-types";
import { isSortKey, termLabel } from "@/lib/archive";
import { BrowseFilters, type BrowseFilterValues, type FilterKey } from "./BrowseFilters";
import { CatalogueRequestForm } from "@/components/contribute/CatalogueRequestForm";
import { BrowseToolbar } from "./BrowseToolbar";
import { ResourceList } from "./ResourceList";
import formStyles from "@/components/ui/form.module.css";
import { Skeleton } from "@/components/ui/Skeleton";
import styles from "@/app/(site)/browse/browse.module.css";

const formats = ["pdf", "docx", "pptx", "xlsx", "jpg", "png", "zip"];
const searchKeys = {
  school: "school_id", programme: "programme_id", course: "course_id",
  instructor: "instructor_id", term: "term_id", type: "type_id", format: "format",
} as const;

async function browseCatalogue(signal: AbortSignal) {
  const [campus, schools, programme, courses, instructor, terms, type] = await Promise.all([
    listCatalogue("campuses", {}, signal), listCatalogue("schools", {}, signal),
    listCatalogue("programmes", {}, signal), listCatalogue("courses", {}, signal),
    listCatalogue("instructors", {}, signal), listCatalogue("terms", {}, signal),
    listCatalogue("resource-types", {}, signal),
  ]);
  return {
    schools,
    options: {
      campus, programme, instructor, type,
      school: schools.map(({ id, abbreviation }) => ({ id, name: abbreviation })),
      course: courses.map(({ id, code }) => ({ id, name: code })),
      term: terms.map(({ id, season, year }) => ({ id, name: termLabel(season, year) })),
      format: formats.map((id) => ({ id, name: id.toUpperCase() })),
    },
  };
}

export function BrowseResults({ query }: { query: string }) {
  const [search, setSearch] = useState<{
    query: string; result?: Page<SearchResult>; error?: string;
  }>();
  const [catalogue, setCatalogue] = useState<{ options: Record<FilterKey, Option[]>; schools: School[] }>();
  const [filtersError, setFiltersError] = useState("");
  const [searchRevision, setSearchRevision] = useState(0);
  const params = new URLSearchParams(query);
  const q = (params.get("q") ?? "").trim().slice(0, 200);
  const sortValue = params.get("sort") ?? "";
  const sort = isSortKey(sortValue) ? sortValue : q ? "relevance" : "newest";
  const pageValue = params.get("page") ?? "";
  const page = /^\d+$/.test(pageValue) ? Math.min(500, Math.max(1, Number(pageValue))) : 1;
  const filters: BrowseFilterValues = {};
  const campus = params.get("campus");
  if (campus) filters.campus = campus;
  for (const key of Object.keys(searchKeys) as (keyof typeof searchKeys)[]) {
    const value = params.get(key);
    if (value) filters[key] = value;
  }

  const searchParams = new URLSearchParams({ q, sort, page: String(page) });
  for (const [key, apiKey] of Object.entries(searchKeys)) {
    const value = filters[key as keyof typeof searchKeys];
    if (value) searchParams.set(apiKey, value);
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

  useEffect(() => {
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
  }, [searchQuery, searchRevision]);

  const pagination = result?.pagination;
  const start = pagination ? (pagination.page - 1) * pagination.per_page : 0;
  const count = pagination?.total ?? (pagination && !pagination.has_more &&
    (pagination.page === 1 || result.items.length > 0) ? start + result.items.length : undefined);
  const last = count === undefined || !pagination ? null : Math.max(1, Math.ceil(count / pagination.per_page));
  function pageHref(target: number) {
    const next = new URLSearchParams(query);
    next.set("page", String(target));
    return `/browse?${next}`;
  }
  const pending = !result && !searchError;

  return (
    <div className={`container ${styles.layout}`}>
      {catalogue ? (
        <BrowseFilters key={query} {...catalogue} selected={filters} q={q} sort={sort} pending={pending} />
      ) : (
        filtersError ? <p className={formStyles.error} role="alert">{filtersError}</p>
          : <Skeleton label="Loading filters…" variant="lines" count={8} className={styles.filterSkeleton} />
      )}
      <div className={styles.results}>
        <BrowseToolbar key={query} q={q} sort={sort} filters={filters} count={count} pending={pending} />
        {pending ? <Skeleton label="Loading resources…" variant="cards" count={6} /> : null}
        {searchError ? <p className={formStyles.error} role="alert">{searchError}</p> : null}
        {result ? (
          <ResourceList resources={result.items} schools={catalogue?.schools ?? []} campuses={catalogue?.options.campus ?? []}
            onResourceHidden={() => setSearchRevision((previous) => previous + 1)} />
        ) : null}
        {result?.items.length === 0 ? (
          <div className={styles.empty}>
            <p className={styles.emptyEyebrow}>No matches</p>
            <h2>Nothing matches these filters.</h2>
            <p>Try another course code, check the term, or clear the filters and search again.</p>
            <Link className={`${formStyles.button} ${formStyles.primary}`} href="/browse">Reset filters</Link>
          </div>
        ) : null}
        {result?.items.length === 0 ? <CatalogueRequestForm initialName={q} /> : null}
        {pagination && (result.items.length > 0 || page > 1) ? (
          <nav className={styles.pagination} aria-label="Browse results pages">
            <p className={styles.showing}>
              {result.items.length ? `Showing ${start + 1} to ${start + result.items.length}` : "No results on this page"}
              {count !== undefined ? ` of ${count}` : ""}
              <span className={styles.perPage}> / {pagination.per_page} per page</span>
            </p>
            <div className={styles.pager}>
              {page > 1 ? <Link className={styles.pageButton} href={pageHref(page - 1)}>Previous</Link>
                : <span className={styles.pageDisabled} aria-disabled="true">Previous</span>}
              <span className={styles.pageNumber} aria-current="page">{page}{last ? ` / ${last}` : ""}</span>
              {pagination.has_more && page < 500 ? <Link className={styles.pageButton} href={pageHref(page + 1)}>Next</Link>
                : <span className={styles.pageDisabled} aria-disabled="true">Next</span>}
            </div>
          </nav>
        ) : null}
      </div>
    </div>
  );
}
