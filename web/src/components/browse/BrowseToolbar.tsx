"use client";

import { useId } from "react";
import type { SortKey } from "@/lib/archive";
import type { BrowseFilterValues } from "./BrowseFilters";
import formStyles from "@/components/ui/form.module.css";
import styles from "./BrowseToolbar.module.css";

type BrowseToolbarProps = {
  q: string;
  sort: SortKey;
  filters: BrowseFilterValues;
  count: number;
};

export function BrowseToolbar({ q, sort, filters, count }: BrowseToolbarProps) {
  const searchId = useId();
  const sortId = useId();
  const filterEntries = Object.entries(filters).flatMap(([name, values]) =>
    values.map((value) => ({ name, value })),
  );

  return (
    <div className={styles.toolbar}>
      <form className={styles.searchForm} action="/browse" method="get" role="search">
        <input type="hidden" name="sort" value={sort} />
        {filterEntries.map((entry) => (
          <input
            key={`${entry.name}-${entry.value}`}
            type="hidden"
            name={entry.name}
            value={entry.value}
          />
        ))}

        <label className={styles.label} htmlFor={searchId}>
          Search the archive
        </label>
        <div className={styles.searchRow}>
          <input
            id={searchId}
            className={`${formStyles.input} ${styles.input}`}
            type="search"
            name="q"
            defaultValue={q}
            placeholder="Course code, title, or instructor"
            autoComplete="off"
            spellCheck={false}
          />
          <button
            className={`${formStyles.button} ${formStyles.primary} ${styles.searchButton}`}
            type="submit"
          >
            Search
          </button>
        </div>
      </form>

      <div className={styles.sort}>
        <label className={styles.label} htmlFor={sortId}>
          Sort by
        </label>
        <select
          id={sortId}
          className={`${formStyles.select} ${styles.select}`}
          name="sort"
          defaultValue={sort}
          onChange={(event) => event.currentTarget.form?.requestSubmit()}
          form="sort-form"
        >
          <option value="newest">Newest</option>
          <option value="helpful">Most helpful</option>
          <option value="course">Course code</option>
        </select>
        <form id="sort-form" action="/browse" method="get" hidden>
          {q ? <input type="hidden" name="q" value={q} /> : null}
          {filterEntries.map((entry) => (
            <input
              key={`sort-${entry.name}-${entry.value}`}
              type="hidden"
              name={entry.name}
              value={entry.value}
            />
          ))}
        </form>
      </div>

      <p className={styles.count} aria-live="polite">
        <span>{count}</span> {count === 1 ? "resource" : "resources"}
      </p>
    </div>
  );
}
