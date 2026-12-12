/* eslint-disable @next/next/no-img-element -- remote avatar URLs are not known at build time. */
import styles from "./Avatar.module.css";

// Theme colours that all keep white initials above 4.5:1 contrast.
const palette = ["#165ba8", "#0d223a", "#1f6b4a", "#7a5200", "#9b2c2c", "#0f4480", "#3b4f8f", "#2f5d6e"];

export function initialsFor(name?: string | null, email?: string | null) {
  const source = name?.trim() || email?.split("@")[0]?.replace(/[._-]+/g, " ").trim() || "";
  const words = source.split(/\s+/).filter(Boolean);
  if (!words.length) return "";
  const letters = words.length === 1 ? words[0].slice(0, 2) : `${words[0][0]}${words[words.length - 1][0]}`;
  return letters.toUpperCase();
}

export function avatarColor(seed: string) {
  let hash = 0;
  for (const character of seed) hash = (hash * 31 + character.charCodeAt(0)) >>> 0;
  return palette[hash % palette.length];
}

type AvatarProps = {
  name?: string | null;
  email?: string | null;
  /** Profile picture URL. The API has no avatar field yet, so this is optional. */
  src?: string | null;
  size?: "sm" | "md" | "lg" | "xl";
  /** Accessible name. Leave empty when nearby text already names the person. */
  label?: string;
  className?: string;
  /** Key of the focus mode text in lib/explain. */
  explain?: string;
};

export function Avatar({ name, email, src, size = "md", label, className, explain }: AvatarProps) {
  const initials = initialsFor(name, email);
  const seed = (email || name || "").toLowerCase();
  const a11y = label ? { role: "img" as const, "aria-label": label } : { "aria-hidden": true as const };
  return (
    <span data-explain={explain} className={`${styles.avatar} ${styles[size]} ${className ?? ""}`}
      style={{ backgroundColor: seed ? avatarColor(seed) : undefined }} {...a11y}>
      {src ? <img className={styles.image} src={src} alt="" /> : initials ? (
        <span className={styles.initials}>{initials}</span>
      ) : (
        <svg className={styles.icon} viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="12" cy="8.5" r="4" fill="currentColor" />
          <path d="M4 20c1.4-4 4.4-6 8-6s6.6 2 8 6" fill="currentColor" />
        </svg>
      )}
    </span>
  );
}
