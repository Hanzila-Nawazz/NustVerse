import type { Metadata } from "next";
import Link from "next/link";
import { BrowseFilters } from "@/components/browse/BrowseFilters";
import { BrowseToolbar } from "@/components/browse/BrowseToolbar";
import { ResourceList } from "@/components/browse/ResourceList";
import { PageHeader } from "@/components/PageHeader";
import formStyles from "@/components/ui/form.module.css";
import {
  PAGE_SIZE,
  filterOptions,
  filterResources,
  isSortKey,
  resources,
  sortResources,
} from "@/lib/archive";
import styles from "./browse.module.css";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export const metadata: Metadata = {
  title: "Browse courses",
  description:
    "Browse past papers, lab manuals, notes, and lecture slides by NUST campus, school, course code, and term.",
  alternates: { canonical: "/browse" },
};

function readOne(value: string | string[] | undefined) {
  if (Array.isArray(value)) return value[0] ?? "";
  return value ?? "";
}

function readMany(value: string | string[] | undefined) {
  if (!value) return [];
  return Array.isArray(value) ? value : [value];
}

export default async function BrowsePage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const params = await searchParams;
  const q = readOne(params.q).trim();
  const sortParam = readOne(params.sort);
  const sort = isSortKey(sortParam) ? sortParam : "newest";

  const filters = {
    campus: readMany(params.campus),
    school: readMany(params.school),
    course: readMany(params.course),
    term: readMany(params.term),
    type: readMany(params.type),
  };

  const filtered = sortResources(
    filterResources(resources, { q, ...filters }),
    sort,
  );

  const requestedPage = Number.parseInt(readOne(params.page), 10);
  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const page = Number.isFinite(requestedPage)
    ? Math.min(Math.max(requestedPage, 1), totalPages)
    : 1;
  const start = (page - 1) * PAGE_SIZE;
  const visible = filtered.slice(start, start + PAGE_SIZE);

  const pageHref = (target: number) => {
    const next = new URLSearchParams();
    if (q) next.set("q", q);
    if (sort !== "newest") next.set("sort", sort);
    for (const [key, values] of Object.entries(filters)) {
      for (const value of values) next.append(key, value);
    }
    if (target > 1) next.set("page", String(target));
    const query = next.toString();
    return query ? `/browse?${query}` : "/browse";
  };

  return (
    <main id="main">
      <PageHeader
        eyebrow="Archive"
        title="Browse the NUST course archive."
        lead="Filter by campus, school, course, and term. Every file stays tied to the offering it was used in."
      />

      <div className={styles.sponsor}>
        <div className={`container ${styles.sponsorInner}`}>
          <span className={styles.sponsorLabel}>Archive support</span>
          <p>Course archive supported by SEECS Department.</p>
        </div>
      </div>

      <div className={`container ${styles.layout}`}>
        <BrowseFilters
          options={filterOptions}
          selected={filters}
          q={q}
          sort={sort}
        />

        <div className={styles.results}>
          <BrowseToolbar
            q={q}
            sort={sort}
            filters={filters}
            count={filtered.length}
          />

          {visible.length > 0 ? (
            <ResourceList resources={visible} />
          ) : (
            <div className={styles.empty}>
              <p className={styles.emptyEyebrow}>No matches</p>
              <h2>Nothing matches these filters.</h2>
              <p>
                Try another course code, check the term, or clear the filters
                and search again.
              </p>
              <Link
                className={`${formStyles.button} ${formStyles.primary}`}
                href="/browse"
              >
                Reset filters
              </Link>
            </div>
          )}

          {filtered.length > 0 ? (
            <nav className={styles.pagination} aria-label="Browse results pages">
              <p className={styles.showing}>
                Showing {start + 1} to {start + visible.length} of{" "}
                {filtered.length}
                <span className={styles.perPage}> / {PAGE_SIZE} per page</span>
              </p>
              <div className={styles.pager}>
                {page > 1 ? (
                  <Link className={styles.pageButton} href={pageHref(page - 1)}>
                    Previous
                  </Link>
                ) : (
                  <span className={styles.pageDisabled} aria-disabled="true">
                    Previous
                  </span>
                )}
                <span className={styles.pageNumber} aria-current="page">
                  {page} / {totalPages}
                </span>
                {page < totalPages ? (
                  <Link className={styles.pageButton} href={pageHref(page + 1)}>
                    Next
                  </Link>
                ) : (
                  <span className={styles.pageDisabled} aria-disabled="true">
                    Next
                  </span>
                )}
              </div>
            </nav>
          ) : null}
        </div>
      </div>
    </main>
  );
}
