import styles from "./Field.module.css";

type FieldProps = {
  id: string;
  label: string;
  hint?: React.ReactNode;
  error?: string;
  required?: boolean;
  className?: string;
  /** Key of the focus mode text in lib/explain. */
  explain?: string;
  children: React.ReactNode;
};

export function fieldDescribedBy(
  id: string,
  hint?: React.ReactNode,
  error?: string,
) {
  return [hint ? `${id}-hint` : null, error ? `${id}-error` : null]
    .filter(Boolean)
    .join(" ") || undefined;
}

export function Field({
  id,
  label,
  hint,
  error,
  required = false,
  className,
  explain,
  children,
}: FieldProps) {
  return (
    <div data-explain={explain} className={`${styles.field} ${className ?? ""}`}>
      <label className={styles.label} htmlFor={id}>
        {label}
        {required ? (
          <span className={styles.required} aria-hidden="true">
            {" "}
            *
          </span>
        ) : null}
      </label>
      {children}
      {hint ? (
        <p className={styles.hint} id={`${id}-hint`}>
          {hint}
        </p>
      ) : null}
      {error ? (
        <p className={styles.error} id={`${id}-error`}>
          {error}
        </p>
      ) : null}
    </div>
  );
}
