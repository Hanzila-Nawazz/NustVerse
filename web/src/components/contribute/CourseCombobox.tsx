"use client";

import { useId, useLayoutEffect, useRef, useState } from "react";
import type { Course } from "@/lib/api-types";
import { courseLabel, courseText, NO_CODE } from "@/lib/courseLabel";
import { surface } from "@/components/surface/Surface";
import styles from "./CourseCombobox.module.css";

const limit = 60;
const panelHeight = 320;
const none = new Set<string>();

function plain(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]/g, "");
}

type Props = {
  id: string;
  courses: Course[];
  value: string;
  followed?: Set<string>;
  programme?: Set<string>;
  invalid?: boolean;
  describedBy?: string;
  disabled?: boolean;
  placeholder?: string;
  /** Shows an x button that clears the choice (onChange("")). */
  clearable?: boolean;
  className?: string;
  onChange: (id: string) => void;
};

/**
 * Searchable course picker shared by the upload form and the browse filter: typing
 * "212" finds CS-212, typing words matches titles. Followed and programme courses
 * come first. The panel scrolls inside 320px and opens upward when there is no room below.
 */
export function CourseCombobox({ id, courses, value, followed = none, programme = none, invalid, describedBy, disabled,
  placeholder, clearable, className, onChange }: Props) {
  const listId = useId();
  const wrapRef = useRef<HTMLDivElement>(null);
  const selected = courses.find((course) => course.id === value);
  const [text, setText] = useState<string>();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [upward, setUpward] = useState(false);
  const [room, setRoom] = useState(panelHeight);
  const typing = text ?? "";
  const needle = plain(typing);
  const rank = (course: Course) => (followed.has(course.id) ? 0 : programme.has(course.id) ? 1 : 2);
  const matches = courses
    .filter((course) => !needle || plain(course.code).includes(needle) || plain(course.title).includes(needle))
    .sort((a, b) => rank(a) - rank(b) || a.code.localeCompare(b.code, undefined, { numeric: true }));
  const shown = matches.slice(0, limit);
  // Nothing to list and nothing typed: keep the panel shut instead of opening it empty.
  const expanded = open && !disabled && (courses.length > 0 || Boolean(typing.trim()));

  // Keep the panel inside the viewport: open upward when the space below is short.
  useLayoutEffect(() => {
    if (!expanded || !wrapRef.current) return;
    const place = () => {
      const box = wrapRef.current?.getBoundingClientRect();
      if (!box) return;
      const below = window.innerHeight - box.bottom - 12;
      const above = box.top - 12;
      const up = below < Math.min(panelHeight, 200) && above > below;
      setUpward(up);
      setRoom(Math.max(120, Math.min(panelHeight, up ? above : below)));
    };
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [expanded]);

  function choose(course: Course) {
    onChange(course.id);
    setText(undefined);
    setOpen(false);
    setActive(-1);
  }

  return (
    <div ref={wrapRef} className={`${styles.combo} ${className ?? ""}`}>
      <input id={id} className={`${surface.input} ${clearable && value ? styles.withClear : ""}`} type="text" role="combobox"
        autoComplete="off" spellCheck={false}
        aria-autocomplete="list" aria-expanded={expanded} aria-controls={listId} aria-invalid={invalid}
        aria-describedby={describedBy} disabled={disabled}
        aria-activedescendant={expanded && shown[active] ? `${listId}-${active}` : undefined}
        placeholder={placeholder ?? (courses.length ? "Type a course code or name, for example 212" : "No courses for this school")}
        value={text ?? (selected ? courseText(selected) : "")}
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
      {clearable && value && !disabled ? (
        <button type="button" className={styles.clear} data-explain="combo.clear" aria-label="Clear course"
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => { setText(undefined); setActive(-1); onChange(""); }}>
          <svg width="12" height="12" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M6 6l12 12M18 6 6 18" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
          </svg>
        </button>
      ) : null}
      <ul id={listId} role="listbox" data-explain="combo.courses" aria-label="Courses" className={`${styles.comboList} ${upward ? styles.up : ""}`}
        style={{ maxHeight: room }} hidden={!expanded}>
        {shown.map((course, index) => {
          const label = courseLabel(course);
          return (
            <li key={course.id} id={`${listId}-${index}`} role="option" aria-selected={index === active}
              onMouseDown={(event) => event.preventDefault()} onClick={() => choose(course)}>
              {label.code ? <span className={styles.comboCode}>{label.code}</span>
                : <span className={styles.comboNoCode}>{NO_CODE}</span>}
              <span className={styles.comboTitle}>{label.title}</span>
              {followed.has(course.id) ? <span className={styles.comboNote}>Following</span>
                : programme.has(course.id) ? <span className={styles.comboNote}>Your programme</span> : null}
            </li>
          );
        })}
        {!shown.length ? (
          <li className={styles.comboEmpty} role="presentation">
            {typing.trim() ? `No course matches “${typing.trim()}”.` : "No courses to show."}
          </li>
        ) : null}
        {matches.length > limit ? (
          <li className={styles.comboEmpty} role="presentation">{matches.length - limit} more. Keep typing to narrow the list.</li>
        ) : null}
      </ul>
    </div>
  );
}
