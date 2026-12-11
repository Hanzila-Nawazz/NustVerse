"use client";

import Link from "next/link";
import { useState } from "react";
import type { SortKey } from "@/lib/archive";
import formStyles from "@/components/ui/form.module.css";
import styles from "./BrowseFilters.module.css";

export type BrowseFilterValues = {
  campus: string[];
  school: string[];
  course: string[];
  term: string[];
  type: string[];
};

type BrowseFiltersProps = {
  options: {
    campus: string[];
    school: string[];
    course: string[];
    term: string[];
    type: string[];
  };
  selected: BrowseFilterValues;
  q: string;
  sort: SortKey;
};

const groups = [
  { key: "campus", label: "Campus" },
  { key: "school", label: "School" },
  { key: "course", label: "Course code" },
  { key: "term", label: "Term" },
  { key: "type", label: "Material type" },
] as const;

export function BrowseFilters({
  options,
  selected,
  q,
  sort,
}: BrowseFiltersProps) {
  const [open, setOpen] = useState(false);

  const activeCount = Object.values(selected).reduce(
    (total, values) => total + values.length,
    0,
  );

  const resetParams = new URLSearchParams();
  if (q) resetParams.set("q", q);
  if (sort !== "newest") resetParams.set("sort", sort);
  const resetQuery = resetParams.toString();
  const resetHref = resetQuery ? `/browse?${resetQuery}` : "/browse";

  return (
    <aside className={styles.sidebar} aria-label="Filter the archive">
      <button
        type="button"
        className={styles.toggle}
        aria-expanded={open}
        aria-controls="filter-panel"
        onClick={() => setOpen((current) => !current)}
      >
        <span>Filters</span>
        {activeCount > 0 ? (
          <span className={styles.count}>{activeCount}</span>
        ) : null}
        <span className={styles.chevron} aria-hidden="true">
          {open ? "−" : "+"}
        </span>
      </button>

      <form
        id="filter-panel"
        className={styles.panel}
        data-open={open}
        action="/browse"
        method="get"
      >
        {q ? <input type="hidden" name="q" value={q} /> : null}
        <input type="hidden" name="sort" value={sort} />

        <div className={styles.head}>
          <h2 className={styles.title}>Filters</h2>
          <Link className={styles.reset} href={resetHref}>
            Reset filters
          </Link>
        </div>

        {groups.map((group) => (
          <fieldset className={styles.group} key={group.key}>
            <legend className={styles.legend}>{group.label}</legend>
            <div className={styles.options}>
              {options[group.key].map((option) => (
                <label className={styles.option} key={`${option}-${selected[group.key].join("|")}`}>
                  <input
                    type="checkbox"
                    name={group.key}
                    value={option}
                    defaultChecked={selected[group.key].includes(option)}
                  />
                  <span>{option}</span>
                </label>
              ))}
            </div>
          </fieldset>
        ))}

        <div className={styles.actions}>
          <button
            className={`${formStyles.button} ${formStyles.primary} ${styles.apply}`}
            type="submit"
          >
            Apply filters
          </button>
          <Link className={styles.clear} href={resetHref}>
            Clear all
          </Link>
        </div>
      </form>
    </aside>
  );
}
