"use client";

import Form from "next/form";

import { useId } from "react";
import type { SortKey } from "@/lib/archive";
import type { BrowseFilterValues } from "./BrowseFilters";
import formStyles from "@/components/ui/form.module.css";
import styles from "./BrowseToolbar.module.css";

type BrowseToolbarProps = {
  q: string;
  sort: SortKey;
  filters: BrowseFilterValues;
  count?: number;
  pending: boolean;
};

export function BrowseToolbar({ q, sort, filters, count, pending }: BrowseToolbarProps) {
  const searchId = useId();
  const sortId = useId();
  const filterEntries = Object.entries(filters).map(([name, value]) => ({ name, value }));

  return (
    <div className={styles.toolbar}>
      <Form className={styles.searchForm} action="/browse" role="search">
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
            maxLength={200}
            defaultValue={q}
            placeholder="Course code, title, or instructor"
            autoComplete="off"
            spellCheck={false}
          />
          <button
            className={`${formStyles.button} ${formStyles.primary} ${styles.searchButton}`}
            type="submit"
            disabled={pending}
          >
            Search
          </button>
        </div>
      </Form>

      <div className={styles.sort}>
        <label className={styles.label} htmlFor={sortId}>
          Sort by
        </label>
        <select
          id={sortId}
          className={`${formStyles.select} ${styles.select}`}
          name="sort"
          defaultValue={sort}
          disabled={pending}
          onChange={(event) => event.currentTarget.form?.requestSubmit()}
          form="sort-form"
        >
          <option value="newest">Newest</option>
          <option value="helpful">Most helpful</option>
          <option value="relevance">Relevance</option>
        </select>
        <Form id="sort-form" action="/browse" hidden>
          {q ? <input type="hidden" name="q" value={q} /> : null}
          {filterEntries.map((entry) => (
            <input
              key={`sort-${entry.name}-${entry.value}`}
              type="hidden"
              name={entry.name}
              value={entry.value}
            />
          ))}
        </Form>
      </div>

      <p className={styles.count} aria-live="polite">
        {count === undefined ? null : <><span>{count}</span> {count === 1 ? "resource" : "resources"}</>}
      </p>
    </div>
  );
}
