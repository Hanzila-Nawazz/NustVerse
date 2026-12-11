import styles from "./PageHeader.module.css";

type PageHeaderProps = {
  eyebrow: string;
  title: string;
  lead?: string;
  width?: "default" | "medium" | "narrow";
};

export function PageHeader({
  eyebrow,
  title,
  lead,
  width = "default",
}: PageHeaderProps) {
  const widthClass =
    width === "narrow"
      ? styles.narrow
      : width === "medium"
        ? styles.medium
        : undefined;

  return (
    <header className={styles.header}>
      <div className="container">
        <div className={widthClass}>
          <p className={styles.eyebrow}>{eyebrow}</p>
          <h1 className={styles.title}>{title}</h1>
          {lead ? <p className={styles.lead}>{lead}</p> : null}
        </div>
      </div>
    </header>
  );
}
