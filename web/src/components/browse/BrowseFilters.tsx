"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import type { Course, Instructor, Option, Programme, School, Term } from "@/lib/api-types";
import { termLabel } from "@/lib/archive";
import { surface } from "@/components/surface/Surface";
import { CourseCombobox } from "@/components/contribute/CourseCombobox";
import { OptionCombobox } from "@/components/ui/OptionCombobox";
import { disambiguateNames, schoolCampusContext } from "@/lib/optionLabels";
import styles from "./BrowseFilters.module.css";

export const filterKeys = ["campus", "school", "programme", "course", "instructor", "term", "type", "format"] as const;
export type FilterKey = (typeof filterKeys)[number];
export type BrowseFilterValues = Partial<Record<FilterKey, string>>;

/** URL value meaning "every school", so the profile default does not come back. */
export const ALL_SCHOOLS = "all";

export type BrowseCatalogue = {
  campuses: Option[];
  schools: School[];
  programmes: Programme[];
  instructors: Instructor[];
  terms: Term[];
  types: Option[];
};

const formats = ["pdf", "docx", "pptx", "xlsx", "jpg", "png", "zip"];
const seasonOrder: Record<string, number> = { spring: 1, summer: 2, fall: 3, autumn: 3, winter: 4 };

type BrowseFiltersProps = {
  catalogue: BrowseCatalogue;
  /** Courses of the chosen school, plus a linked course from outside it. */
  courses: Course[];
  coursesLoading: boolean;
  /** Filters as shown, including the profile default and the "all" school value. */
  selected: BrowseFilterValues;
  /** Current URL query, kept for q and sort. */
  query: string;
  pending: boolean;
};

export function BrowseFilters({ catalogue, courses, coursesLoading, selected, query, pending }: BrowseFiltersProps) {
  const router = useRouter();
  const id = useId();
  const extra = Boolean(selected.programme || selected.instructor || selected.format);
  const [more, setMore] = useState(extra);
  const school = selected.school === ALL_SCHOOLS ? "" : selected.school ?? "";
  const campus = selected.campus ?? "";

  const schools = catalogue.schools.filter((item) => !campus || item.campus_id === campus);
  let programmes = school ? catalogue.programmes.filter((item) => item.school_id === school || item.id === selected.programme) : [];
  // A programme from a link may sit outside the chosen school: keep it visible.
  if (!school && selected.programme) programmes.push(...catalogue.programmes.filter((item) => item.id === selected.programme));
  programmes = disambiguateNames(programmes, (item) => schoolCampusContext(item, catalogue.schools, catalogue.campuses));
  const terms = [...catalogue.terms].sort((a, b) => b.year - a.year ||
    (seasonOrder[b.season.toLowerCase()] ?? 0) - (seasonOrder[a.season.toLowerCase()] ?? 0));

  function go(changes: BrowseFilterValues) {
    const next = new URLSearchParams(query);
    for (const key of filterKeys) {
      const value = key in changes ? changes[key] : selected[key];
      if (value) next.set(key, value);
      else next.delete(key);
    }
    next.delete("page");
    router.push(`/browse?${next}`);
  }

  function chooseCampus(value: string) {
    const inCampus = catalogue.schools.filter((item) => !value || item.campus_id === value);
    const keep = inCampus.some((item) => item.id === school);
    const only = inCampus.length === 1 ? inCampus[0].id : "";
    const nextSchool = keep ? school : only;
    go({
      campus: value,
      school: nextSchool || ALL_SCHOOLS,
      ...(nextSchool === school ? {} : { course: "", programme: "" }),
    });
  }

  function chooseSchool(value: string) {
    go({ school: value || ALL_SCHOOLS, course: "", programme: "" });
  }

  const clear = new URLSearchParams();
  const params = new URLSearchParams(query);
  for (const key of ["q", "sort"]) {
    const value = params.get(key);
    if (value) clear.set(key, value);
  }
  clear.set("school", ALL_SCHOOLS);
  const active = filterKeys.some((key) => key === "school" ? Boolean(school) : Boolean(selected[key]));

  function select({ key, label, items, all, onChange, disabled = false, explain }: {
    key: FilterKey; label: string; items: Option[]; all: string; onChange?: (value: string) => void; disabled?: boolean;
    /** Key of the focus mode text in lib/explain. */
    explain: string;
  }) {
    const value = key === "school" ? school : selected[key] ?? "";
    return (
      <div className={styles.field} data-explain={explain}>
        <label className={styles.label} htmlFor={`${id}-${key}`}>{label}</label>
        <select id={`${id}-${key}`} className={`${surface.select} ${styles.select}`} value={value}
          disabled={pending || disabled}
          onChange={(event) => (onChange ?? ((next: string) => go({ [key]: next })))(event.target.value)}>
          <option value="">{all}</option>
          {items.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
      </div>
    );
  }

  return (
    <div className={styles.filters} data-explain="browse.filters" role="group" aria-label="Filter the archive">
      <div className={styles.row}>
        {select({ key: "campus", label: "Campus", items: catalogue.campuses, all: "All campuses", onChange: chooseCampus, explain: "browse.campus" })}
        {select({ key: "school", label: "School", items: schools.map((item) => ({ id: item.id, name: item.abbreviation })), all: "All schools",
          onChange: chooseSchool, explain: "browse.school" })}
        <div className={styles.field} data-explain="browse.course">
          <label className={styles.label} htmlFor={`${id}-course`}>Course</label>
          <CourseCombobox id={`${id}-course`} className={styles.course} courses={courses} value={selected.course ?? ""} clearable
            placeholder={coursesLoading ? "Loading courses…" : school ? "All courses" : "Pick a school first"}
            disabled={pending || coursesLoading || (!school && !selected.course)} onChange={(next) => go({ course: next })} />
        </div>
        {select({ key: "term", label: "Term", items: terms.map((item) => ({ id: item.id, name: termLabel(item.season, item.year) })), all: "Any term",
          explain: "browse.term" })}
        {select({ key: "type", label: "Material type", items: catalogue.types, all: "Any type", explain: "browse.type" })}
        <div className={styles.tools}>
          <button type="button" className={surface.link} data-explain="browse.moreFilters" aria-expanded={more} aria-controls={`${id}-more`}
            onClick={() => setMore((value) => !value)}>
            {more ? "Fewer filters" : "More filters"}
          </button>
          {active ? <Link className={surface.link} data-explain="browse.clearFilters" href={`/browse?${clear}`} aria-label="Clear all filters">Clear</Link> : null}
        </div>
      </div>
      <div id={`${id}-more`} className={styles.row} hidden={!more}>
        <div className={styles.field} data-explain="browse.programme">
          <label className={styles.label} htmlFor={`${id}-programme`}>Programme</label>
          <OptionCombobox id={`${id}-programme`} className={styles.course} listLabel="Programmes" clearable
            options={programmes.map((item) => ({ value: item.id, label: item.name }))} value={selected.programme ?? ""}
            emptyLabel={school ? "Any programme" : "Pick a school first"} placeholder="Type to search programmes"
            disabled={pending || (!school && !selected.programme)} onChange={(next) => go({ programme: next })} />
        </div>
        {select({ key: "instructor", label: "Instructor", items: [...catalogue.instructors].sort((a, b) => a.name.localeCompare(b.name)),
          all: "Any instructor", explain: "browse.instructor" })}
        {select({ key: "format", label: "File format", items: formats.map((item) => ({ id: item, name: item.toUpperCase() })), all: "Any format",
          explain: "browse.format" })}
      </div>
      {campus && !school ? <p className={surface.muted} data-explain="browse.campusNote">Pick a school to narrow results to this campus.</p> : null}
    </div>
  );
}
