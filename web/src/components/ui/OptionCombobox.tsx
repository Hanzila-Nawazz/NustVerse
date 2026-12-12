"use client";

import { useId, useLayoutEffect, useRef, useState } from "react";
import { surface } from "@/components/surface/Surface";
import styles from "@/components/contribute/CourseCombobox.module.css";
import local from "./OptionCombobox.module.css";

const panelHeight = 320;

export type ComboOption = { value: string; label: string };

type Props = {
  id: string;
  options: ComboOption[];
  value: string;
  onChange: (value: string) => void;
  /** Text shown while typing in an empty box. */
  placeholder?: string;
  /** Shown as the box text when value is "", for example "All accessible programmes". */
  emptyLabel?: string;
  /** Shows an x button that clears the choice (onChange("")). */
  clearable?: boolean;
  required?: boolean;
  disabled?: boolean;
  invalid?: boolean;
  describedBy?: string;
  className?: string;
  /** Accessible name for the list and the clear button, for example "Programmes". */
  listLabel?: string;
};

function words(value: string) {
  return value.toLowerCase().split(/\s+/).filter(Boolean);
}

/**
 * Searchable replacement for long native selects. Chrome on Linux opens a long native
 * list over the control, so the first click's mouse-up picked a random option. Here the
 * panel opens below (or above when there is no room), scrolls inside 320px, and opening
 * never picks anything: only a click, or Enter on a highlighted option, changes the value.
 */
export function OptionCombobox({ id, options, value, onChange, placeholder, emptyLabel, clearable, required, disabled,
  invalid, describedBy, className, listLabel = "Options" }: Props) {
  const listId = useId();
  const wrapRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const selected = value ? options.find((option) => option.value === value) : undefined;
  const [text, setText] = useState<string>();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [upward, setUpward] = useState(false);
  const [room, setRoom] = useState(panelHeight);
  const typing = text ?? "";
  const needles = words(typing);
  const shown = options.filter((option) => {
    if (!option.value) return false;
    const label = option.label.toLowerCase();
    return needles.every((needle) => label.includes(needle));
  });
  const expanded = open && !disabled;

  // A typed but unpicked text must not satisfy "required": only a chosen value does.
  useLayoutEffect(() => {
    inputRef.current?.setCustomValidity(required && !value ? "Choose an option from the list." : "");
  }, [required, value]);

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

  function choose(option: ComboOption) {
    onChange(option.value);
    setText(undefined);
    setOpen(false);
    setActive(-1);
  }

  return (
    <div ref={wrapRef} className={`${styles.combo} ${className ?? ""}`}>
      <input ref={inputRef} id={id} className={`${surface.input} ${clearable && value ? styles.withClear : ""}`} type="text"
        role="combobox" autoComplete="off" spellCheck={false} required={required}
        aria-autocomplete="list" aria-expanded={expanded} aria-controls={listId} aria-invalid={invalid}
        aria-describedby={describedBy} disabled={disabled}
        aria-activedescendant={expanded && shown[active] ? `${listId}-${active}` : undefined}
        placeholder={expanded ? (placeholder ?? "Type to search") : (emptyLabel ?? placeholder)}
        value={text ?? selected?.label ?? ""}
        onFocus={(event) => { setOpen(true); setActive(-1); event.currentTarget.select(); }}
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
            const option = shown[active] ?? (text && shown.length === 1 ? shown[0] : undefined);
            if (option) choose(option);
          } else if (event.key === "Escape" && expanded) {
            event.preventDefault();
            setOpen(false);
            setText(undefined);
            setActive(-1);
          }
        }} />
      {clearable && value && !disabled ? (
        <button type="button" className={styles.clear} data-explain="combo.clear" aria-label={`Clear ${listLabel.toLowerCase()}`}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => { setText(undefined); setActive(-1); onChange(""); }}>
          <svg width="12" height="12" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M6 6l12 12M18 6 6 18" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
          </svg>
        </button>
      ) : null}
      <ul id={listId} role="listbox" data-explain="combo.list" aria-label={listLabel}
        className={`${styles.comboList} ${local.list} ${upward ? styles.up : ""}`}
        style={{ maxHeight: room }} hidden={!expanded}>
        {shown.map((option, index) => (
          <li key={option.value} id={`${listId}-${index}`} role="option" aria-selected={index === active}
            data-current={option.value === value || undefined}
            onMouseDown={(event) => event.preventDefault()} onClick={() => choose(option)}>
            {option.label}
          </li>
        ))}
        {!shown.length ? (
          <li className={styles.comboEmpty} role="presentation">
            {typing.trim() ? <>Nothing matches “{typing.trim()}”.</> : "No options."}
          </li>
        ) : null}
      </ul>
    </div>
  );
}
