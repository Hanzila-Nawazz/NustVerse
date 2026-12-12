"use client";

import Form from "next/form";

import Link from "next/link";
import { useRef, useState } from "react";
import type { Option, School } from "@/lib/api-types";
import type { SortKey } from "@/lib/archive";
import formStyles from "@/components/ui/form.module.css";
import styles from "./BrowseFilters.module.css";

export const groups = [
  { key: "campus", label: "Campus" },
  { key: "school", label: "School" },
  { key: "programme", label: "Programme" },
  { key: "course", label: "Course code" },
  { key: "instructor", label: "Instructor" },
  { key: "term", label: "Term" },
  { key: "type", label: "Material type" },
  { key: "format", label: "File format" },
] as const;

export type FilterKey = (typeof groups)[number]["key"];
export type BrowseFilterValues = Partial<Record<FilterKey, string>>;

type BrowseFiltersProps = {
  options: Record<FilterKey, Option[]>;
  schools: School[];
  selected: BrowseFilterValues;
  q: string;
  sort: SortKey;
  pending: boolean;
};

export function BrowseFilters({
  options,
  selected,
  q,
  sort,
  schools,
  pending,
}: BrowseFiltersProps) {
  const toggle = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);

  const [campus, setCampus] = useState(selected.campus ?? "");
  const [school, setSchool] = useState(selected.school ?? "");
  // Narrow long option lists (thousands of course codes) without unmounting
  // radios, so a checked option is still submitted when it is filtered out.
  const [narrow, setNarrow] = useState<Partial<Record<FilterKey, string>>>({});
  const activeCount = Object.values(selected).filter(Boolean).length;

  const resetParams = new URLSearchParams();
  if (q) resetParams.set("q", q);
  if (sort !== "newest") resetParams.set("sort", sort);
  const resetQuery = resetParams.toString();
  const resetHref = resetQuery ? `/browse?${resetQuery}` : "/browse";

  return (
    <aside className={styles.sidebar} aria-label="Filter the archive" onKeyDown={(event) => {
      if (event.key !== "Escape" || !open || !toggle.current?.getClientRects().length) return;
      event.preventDefault();
      setOpen(false);
      toggle.current.focus();
    }}>
      <button
        ref={toggle}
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

      <Form
        id="filter-panel"
        className={styles.panel}
        data-open={open}
        action="/browse"
      >
        {q ? <input type="hidden" name="q" value={q} /> : null}
        <input type="hidden" name="sort" value={sort} />

        <div className={styles.head}>
          <h2 className={styles.title}>Filters</h2>
          <Link className={styles.reset} href={resetHref}>
            Reset filters
          </Link>
        </div>

        {groups.map((group) => {
          const available = group.key === "school" && campus
            ? options.school.filter((option) => schools.some((item) => item.id === option.id && item.campus_id === campus))
            : options[group.key];
          return (
          <fieldset className={styles.group} key={group.key}>
            <legend className={styles.legend}>{group.label}</legend>
            {available.length > 12 ? (
              <input type="search" className={styles.narrow} value={narrow[group.key] ?? ""}
                aria-label={`Find a ${group.label.toLowerCase()}`} placeholder={`Find a ${group.label.toLowerCase()}`}
                onChange={(event) => setNarrow((current) => ({ ...current, [group.key]: event.target.value }))}
                onKeyDown={(event) => { if (event.key === "Enter") event.preventDefault(); }} />
            ) : null}
            <div className={`${styles.options} ${available.length > 12 ? styles.scroll : ""}`}>
              {[{ id: "", name: "All" }, ...available].map((option) => (
                <label className={styles.option} key={option.id}
                  hidden={Boolean(option.id && narrow[group.key]?.trim() &&
                    !option.name.toLowerCase().includes(narrow[group.key]!.trim().toLowerCase()))}>
                  <input
                    type="radio"
                    name={group.key}
                    value={option.id}
                    defaultChecked={group.key === "campus" || group.key === "school"
                      ? undefined : (selected[group.key] ?? "") === option.id}
                    checked={group.key === "campus" ? campus === option.id
                      : group.key === "school" ? school === option.id : undefined}
                    onChange={() => {
                      if (group.key === "campus") {
                        setCampus(option.id);
                        if (!schools.some((item) => item.id === school && (!option.id || item.campus_id === option.id))) setSchool("");
                      }
                      if (group.key === "school") setSchool(option.id);
                    }}
                  />
                  <span>{option.name}</span>
                </label>
              ))}
            </div>
          </fieldset>
          );
        })}

        {campus && !school ? <p className={formStyles.feedback}>Choose a school to filter by campus.</p> : null}
        <div className={styles.actions}>
          <button
            className={`${formStyles.button} ${formStyles.primary} ${styles.apply}`}
            type="submit"
            disabled={pending || Boolean(campus && !school)}
          >
            Apply filters
          </button>
          <Link className={styles.clear} href={resetHref}>
            Clear all
          </Link>
        </div>
      </Form>
    </aside>
  );
}
