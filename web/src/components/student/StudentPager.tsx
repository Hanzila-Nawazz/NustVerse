"use client";

import formStyles from "@/components/ui/form.module.css";

export function StudentPager({ page, more, onPage, label }: {
  page: number; more: boolean; onPage: (page: number) => void; label: string;
}) {
  if (page === 1 && !more) return null;
  return (
    <nav aria-label={label} className={formStyles.actions} data-explain="pager.nav">
      <button type="button" className={`${formStyles.button} ${formStyles.secondary}`} data-explain="pager.previous"
        disabled={page === 1} onClick={() => onPage(page - 1)}>Previous</button>
      <span aria-current="page" data-explain="pager.page">Page {page}</span>
      <button type="button" className={`${formStyles.button} ${formStyles.secondary}`} data-explain="pager.next"
        disabled={!more || page >= 500} onClick={() => onPage(page + 1)}>Next</button>
    </nav>
  );
}
