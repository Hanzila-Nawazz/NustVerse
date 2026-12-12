// Course codes for display. About 470 catalogue courses have no official code and
// carry a placeholder built from the title, for example "NO-CODE-ADVANCED-STATISTICS"
// or "SE-210-SOFTWARE-DESIGN-AND-ARCHITECTURE". Those show the title only with a
// muted "No code" note instead of the long placeholder.

export type CourseLabel = {
  /** Official code, or null when the stored code is a placeholder. */
  code: string | null;
  title: string;
};

export const NO_CODE = "No code";

function slug(value: string) {
  return value.toUpperCase().replace(/[^A-Z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

/** True when the stored code is a placeholder rather than an official course code. */
export function isPlaceholderCode(code: string, title = "") {
  const upper = code.trim().toUpperCase();
  if (upper.startsWith("NO-CODE-") || upper === "NO-CODE") return true;
  const parts = upper.split("-").filter(Boolean);
  if (parts.length < 3) return false;
  // A third hyphen-joined segment onward that repeats the title marks a placeholder.
  const rest = parts.slice(2).join("-");
  const name = slug(title);
  if (!name || rest.length < 4) return false;
  if (name === rest || name.startsWith(rest) || rest.startsWith(name)) return true;
  // Title edited after the placeholder was made: the first title word still opens the tail.
  const first = parts[2];
  return /^[A-Z]{3,}$/.test(first) && name.split("-")[0] === first;
}

export function courseLabel(course: { code?: string | null; title?: string | null }): CourseLabel {
  const code = course.code?.trim() ?? "";
  const title = course.title?.trim() ?? "";
  if (!code || isPlaceholderCode(code, title)) return { code: null, title: title || code };
  return { code, title };
}

/** One-line text, for inputs and plain strings: "CS-212 · Data Structures" or "Advanced Statistics (No code)". */
export function courseText(course: { code?: string | null; title?: string | null }) {
  const label = courseLabel(course);
  return label.code ? (label.title ? `${label.code} · ${label.title}` : label.code) : `${label.title} (${NO_CODE})`;
}

/** Short reference used where only the code fits: the code, or the title for placeholders. */
export function courseShort(course: { code?: string | null; title?: string | null }) {
  const label = courseLabel(course);
  return label.code ?? label.title;
}
