export const NUST_EMAIL_DOMAINS = [
  "@seecs.edu.pk",
  "@student.nust.edu.pk",
  "@nust.edu.pk",
] as const;

export function validateNustEmail(value: string): string | null {
  const email = value.trim().toLowerCase();

  if (!email) return "Enter your NUST email address.";

  const basic = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!basic.test(email)) return "Enter a valid email address.";

  const domain = `@${email.split("@")[1]}`;
  if (!NUST_EMAIL_DOMAINS.includes(domain as (typeof NUST_EMAIL_DOMAINS)[number])) {
    return "Use an official NUST address: @seecs.edu.pk, @student.nust.edu.pk, or @nust.edu.pk.";
  }

  return null;
}

export function normalizeCourseCode(value: string) {
  return value.trim().toUpperCase().replace(/\s+/g, "");
}

export function validateCourseCode(value: string): string | null {
  const code = normalizeCourseCode(value);
  if (!code) return "Enter the course code.";
  if (!/^[A-Z]{2,4}-\d{3}$/.test(code)) {
    return "Use the official format, for example CS-344 or MATH-101.";
  }
  return null;
}

export function validateHttpsUrl(value: string): string | null {
  if (!value.trim()) return "Enter the URL for the material.";

  try {
    const url = new URL(value.trim());
    if (url.protocol !== "http:" && url.protocol !== "https:") {
      return "Use a link that starts with http:// or https://.";
    }
  } catch {
    return "Enter a valid URL, including https://.";
  }

  return null;
}

export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;
export const ACCEPTED_EXTENSIONS = ["pdf", "docx", "pptx", "zip"] as const;
export const ACCEPTED_FILE_TYPES = ".pdf,.docx,.pptx,.zip";

export function fileExtension(name: string) {
  return name.split(".").pop()?.toLowerCase() ?? "";
}

export function validateUploadFile(file: File | null): string | null {
  if (!file) return "Choose a file to upload.";

  if (
    !ACCEPTED_EXTENSIONS.includes(
      fileExtension(file.name) as (typeof ACCEPTED_EXTENSIONS)[number],
    )
  ) {
    return "Upload a PDF, DOCX, PPTX, or ZIP file.";
  }

  if (file.size > MAX_UPLOAD_BYTES) {
    return "The file is larger than 25 MB. Compress it or split the material.";
  }

  if (file.size === 0) return "The selected file is empty.";

  return null;
}

export function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
