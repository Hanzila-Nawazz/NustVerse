"use client";

import formStyles from "@/components/ui/form.module.css";

export function StudentPager({ page, more, onPage, label }: {
  page: number; more: boolean; onPage: (page: number) => void; label: string;
}) {
  if (page === 1 && !more) return null;
  return (
    <nav aria-label={label} className={formStyles.actions}>
      <button type="button" className={`${formStyles.button} ${formStyles.secondary}`}
        disabled={page === 1} onClick={() => onPage(page - 1)}>Previous</button>
      <span aria-current="page">Page {page}</span>
      <button type="button" className={`${formStyles.button} ${formStyles.secondary}`}
        disabled={!more || page >= 500} onClick={() => onPage(page + 1)}>Next</button>
    </nav>
  );
}
