export function validateNustEmail(value: string, domains?: string[]): string | null {
  const email = value.trim().toLowerCase();
  if (!email) return "Enter your NUST email address.";
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return "Enter a valid email address.";
  }
  if (domains && !domains.includes(email.split("@")[1])) {
    return "Use a NUST email address from one of the allowed domains.";
  }
  return null;
}

export const PASSWORD_HINT = "Use at least 8 characters with a capital letter, a small letter, a number and a symbol such as ! or @.";

export function validatePassword(password: string) {
  if (password.length > 128) return "Use 128 characters or fewer.";
  const missing = [
    password.length < 8 && "at least 8 characters",
    !/[A-Z]/.test(password) && "a capital letter",
    !/[a-z]/.test(password) && "a small letter",
    !/[0-9]/.test(password) && "a number",
    !/[^A-Za-z0-9\s]/.test(password) && "a symbol such as ! or @",
  ].filter(Boolean);
  return missing.length ? `Your password still needs ${missing.join(", ")}.` : null;
}

export function validateMaterialUrl(value: string): string | null {
  if (!value.trim()) return "Enter the URL for the material.";
  if (value.trim().length > 4096) return "Use a link with at most 4,096 characters.";
  try {
    const url = new URL(value.trim());
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) {
      return "Use an HTTP or HTTPS link without credentials.";
    }
  } catch {
    return "Enter a valid URL, including https://.";
  }
  return null;
}

export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;
export const MAX_UPLOAD_FILES = 5;
export const ACCEPTED_FILE_TYPES = ".pdf,.docx,.pptx,.xlsx,.jpg,.jpeg,.png,.zip";
export const FILE_HINT = "PDF, DOCX, PPTX, XLSX, JPG, PNG, or ZIP. Maximum 25 MB per file.";

export function validateUploadFiles(files: File[]): string | null {
  if (files.length === 0) return "Choose a file to upload.";
  if (files.length > MAX_UPLOAD_FILES) return "Choose up to five files.";
  for (const file of files) {
    const name = file.name.trim();
    if (name.length > 180 || /[\x00-\x1f\x7f/\\]/.test(name)) {
      return "Use a file name of at most 180 characters without slashes or control characters.";
    }
    if (!/\.(pdf|docx|pptx|xlsx|jpe?g|png|zip)$/i.test(name)) return FILE_HINT;
    if (file.size > MAX_UPLOAD_BYTES) return "Each file must be 25 MB or smaller.";
    if (file.size === 0) return "One of the selected files is empty.";
  }
  return null;
}

export function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
