import styles from "./FileBadge.module.css";

const formatHues: Record<string, number> = {
  pdf: 4, docx: 214, pptx: 24, xlsx: 142, jpg: 172, png: 172, zip: 262, link: 292,
};

/** A small document glyph coloured by file type, used as the tile visual. */
export function FileBadge({ format, size = "md" }: { format: string; size?: "sm" | "md" }) {
  const key = format.toLowerCase();
  return (
    <span className={`${styles.badge} ${styles[size]} hue`} style={{ ["--hue" as string]: String(formatHues[key] ?? 212) }}
      aria-hidden="true">
      <span className={styles.fold} />
      <span className={styles.label}>{key === "link" ? "URL" : key.toUpperCase()}</span>
    </span>
  );
}
