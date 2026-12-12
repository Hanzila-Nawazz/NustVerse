import type { ReactNode } from "react";
import { surface } from "@/components/surface/Surface";
import styles from "./ContributeForm.module.css";

export function describedBy(id: string, hint?: unknown, error?: string) {
  return [hint ? `${id}-hint` : null, error ? `${id}-error` : null].filter(Boolean).join(" ") || undefined;
}

/** Label, control, hint and error, styled for the upload pages. */
export function FormField({ id, label, hint, error, required, className, explain, children }: {
  /** Key of the focus mode text in lib/explain. */
  explain?: string;
  id: string; label: string; hint?: ReactNode; error?: string; required?: boolean; className?: string; children: ReactNode;
}) {
  return (
    <div data-explain={explain} className={`${styles.field} ${className ?? ""}`}>
      <label className={surface.label} htmlFor={id}>
        {label}{required ? <span className={styles.required} aria-hidden="true"> *</span> : null}
      </label>
      {children}
      {hint ? <p className={styles.hint} id={`${id}-hint`}>{hint}</p> : null}
      {error ? <p className={styles.error} id={`${id}-error`}>{error}</p> : null}
    </div>
  );
}
