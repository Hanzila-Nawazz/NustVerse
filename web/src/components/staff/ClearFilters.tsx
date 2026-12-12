"use client";

import css from "./ClearFilters.module.css";

/** "Clear" text button for a filter toolbar. Rendered only while a filter differs from its default. */
export function ClearFilters({ show, onClear, label = "Clear" }: { show: boolean; onClear: () => void; label?: string }) {
  if (!show) return null;
  return <button type="button" className={css.clear} data-explain="staff.clear-filters" onClick={onClear} aria-label="Clear filters">{label}</button>;
}
