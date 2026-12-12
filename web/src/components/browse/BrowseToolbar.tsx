"use client";

import Form from "next/form";
import { useId } from "react";
import type { SortKey } from "@/lib/archive";
import { Icon } from "@/components/ui/Icon";
import { surface } from "@/components/surface/Surface";
import type { BrowseFilterValues } from "./BrowseFilters";
import { SearchCombobox } from "./SearchCombobox";
import styles from "./BrowseToolbar.module.css";

type BrowseToolbarProps = {
  q: string;
  sort: SortKey;
  /** Filters as shown on the page, so a new search keeps them. */
  filters: BrowseFilterValues;
  pending: boolean;
};

export function BrowseToolbar({ q, sort, filters, pending }: BrowseToolbarProps) {
  const searchId = useId();
  const sortId = useId();
  const filterEntries = Object.entries(filters).filter(([, value]) => value).map(([name, value]) => ({ name, value: value! }));

  return (
    <div className={styles.toolbar}>
      <Form className={styles.searchForm} action="/browse" role="search">
        <input type="hidden" name="sort" value={sort} />
        {filterEntries.map((entry) => (
          <input key={`${entry.name}-${entry.value}`} type="hidden" name={entry.name} value={entry.value} />
        ))}
        <label className={surface.srOnly} htmlFor={searchId}>Search the archive</label>
        <div className={styles.searchBox} data-explain="browse.searchBox">
          <Icon name="search" size={18} className={styles.searchIcon} />
          <SearchCombobox id={searchId} initial={q} className={`${surface.input} ${styles.searchInput}`}
            placeholder="Search by course code, title or instructor" />
        </div>
        <button className={surface.primary} data-explain="browse.searchButton" type="submit" disabled={pending}>Search</button>
      </Form>

      <div className={styles.sort} data-explain="browse.sort">
        <label className={styles.sortLabel} htmlFor={sortId}>Sort</label>
        <select id={sortId} className={`${surface.select} ${styles.sortSelect}`} name="sort" defaultValue={sort}
          disabled={pending} form="sort-form" onChange={(event) => event.currentTarget.form?.requestSubmit()}>
          <option value="newest">Newest</option>
          <option value="helpful">Most helpful</option>
          <option value="relevance">Relevance</option>
        </select>
        <Form id="sort-form" action="/browse" hidden>
          {q ? <input type="hidden" name="q" value={q} /> : null}
          {filterEntries.map((entry) => (
            <input key={`sort-${entry.name}-${entry.value}`} type="hidden" name={entry.name} value={entry.value} />
          ))}
        </Form>
      </div>
    </div>
  );
}
