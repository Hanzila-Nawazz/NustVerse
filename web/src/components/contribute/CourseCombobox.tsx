"use client";

import { useId, useState } from "react";
import type { Course } from "@/lib/api-types";
import { surface } from "@/components/surface/Surface";
import styles from "./ContributeForm.module.css";

const limit = 60;

function plain(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]/g, "");
}

type Props = {
  id: string;
  courses: Course[];
  value: string;
  followed: Set<string>;
  programme: Set<string>;
  invalid?: boolean;
  describedBy?: string;
  disabled?: boolean;
  onChange: (id: string) => void;
};

/** Searchable course picker: typing "212" finds CS-212. Followed and programme courses come first. */
export function CourseCombobox({ id, courses, value, followed, programme, invalid, describedBy, disabled, onChange }: Props) {
  const listId = useId();
  const selected = courses.find((course) => course.id === value);
  const [text, setText] = useState<string>();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const typing = text ?? "";
  const needle = plain(typing);
  const rank = (course: Course) => (followed.has(course.id) ? 0 : programme.has(course.id) ? 1 : 2);
  const matches = courses
    .filter((course) => !needle || plain(course.code).includes(needle) || plain(course.title).includes(needle))
    .sort((a, b) => rank(a) - rank(b) || a.code.localeCompare(b.code, undefined, { numeric: true }));
  const shown = matches.slice(0, limit);
  const expanded = open && !disabled;

  function choose(course: Course) {
    onChange(course.id);
    setText(undefined);
    setOpen(false);
    setActive(-1);
  }

  return (
    <div className={styles.combo}>
      <input id={id} className={surface.input} type="text" role="combobox" autoComplete="off" spellCheck={false}
        aria-autocomplete="list" aria-expanded={expanded} aria-controls={listId} aria-invalid={invalid}
        aria-describedby={describedBy} disabled={disabled}
        aria-activedescendant={expanded && shown[active] ? `${listId}-${active}` : undefined}
        placeholder={courses.length ? "Type a course code or name, for example 212" : "No courses for this school"}
        value={text ?? (selected ? `${selected.code} · ${selected.title}` : "")}
        onFocus={(event) => { setOpen(true); event.currentTarget.select(); }}
        onBlur={() => { setOpen(false); setText(undefined); setActive(-1); }}
        onChange={(event) => { setText(event.target.value); setOpen(true); setActive(0); }}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            setOpen(true);
            if (!shown.length) return;
            const step = event.key === "ArrowDown" ? 1 : -1;
            const next = active < 0 ? (step === 1 ? 0 : shown.length - 1) : (active + step + shown.length) % shown.length;
            setActive(next);
            document.getElementById(`${listId}-${next}`)?.scrollIntoView({ block: "nearest" });
          } else if (event.key === "Enter" && expanded) {
            event.preventDefault();
            const course = shown[active] ?? (shown.length === 1 ? shown[0] : undefined);
            if (course) choose(course);
          } else if (event.key === "Escape" && expanded) {
            event.preventDefault();
            setOpen(false);
            setText(undefined);
          }
        }} />
      <ul id={listId} role="listbox" aria-label="Courses" className={styles.comboList} hidden={!expanded}>
        {shown.map((course, index) => (
          <li key={course.id} id={`${listId}-${index}`} role="option" aria-selected={index === active}
            onMouseDown={(event) => event.preventDefault()} onClick={() => choose(course)}>
            <span className={styles.comboCode}>{course.code}</span>
            <span className={styles.comboTitle}>{course.title}</span>
            {followed.has(course.id) ? <span className={styles.comboNote}>Following</span>
              : programme.has(course.id) ? <span className={styles.comboNote}>Your programme</span> : null}
          </li>
        ))}
        {!shown.length ? <li className={styles.comboEmpty} role="presentation">No course matches “{typing.trim()}”.</li> : null}
        {matches.length > limit ? (
          <li className={styles.comboEmpty} role="presentation">{matches.length - limit} more. Keep typing to narrow the list.</li>
        ) : null}
      </ul>
    </div>
  );
}
