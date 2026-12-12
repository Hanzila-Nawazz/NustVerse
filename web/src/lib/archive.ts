import type { CatalogueRequest, ResourceStatus } from "./api-types";

export type SortKey = "relevance" | "newest" | "helpful";

export function isSortKey(value: string): value is SortKey {
  return value === "relevance" || value === "newest" || value === "helpful";
}

export function formatDate(value: string) {
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric", month: "short", year: "numeric", timeZone: "UTC",
  }).format(new Date(value));
}

export function termLabel(season?: string, year?: number) {
  return season && year ? `${season} ${year}` : "Unknown term";
}

export const statusLabels: Record<ResourceStatus, string> = {
  draft: "Draft",
  processing: "Processing",
  pending_review: "In review",
  published: "Published",
  changes_requested: "Changes requested",
  rejected: "Rejected",
  hidden: "Hidden",
  archived: "Archived",
  check_failed: "Check failed",
};

/** True while the content check keeps an upload back for a moderator. */
export function isHeld(upload: { status: ResourceStatus; content_flags?: string[] }) {
  return upload.status === "pending_review" && !!upload.content_flags?.length;
}

export const heldLabel = "On hold, not published";

export const requestLabels: Record<CatalogueRequest["status"], string> = {
  pending_moderator: "Awaiting moderator review",
  pending_admin: "Awaiting administrator review",
  approved: "Approved",
  rejected: "Rejected",
};

/** Page buttons: first, last, the current page and its neighbours, with gaps between. */
export function pageList(page: number, last: number): (number | "gap")[] {
  const wanted = new Set([1, last, page - 1, page, page + 1].filter((value) => value >= 1 && value <= last));
  const sorted = [...wanted].sort((a, b) => a - b);
  const out: (number | "gap")[] = [];
  for (const value of sorted) {
    const previous = out[out.length - 1];
    if (typeof previous === "number" && value - previous === 2) out.push(previous + 1);
    else if (typeof previous === "number" && value - previous > 2) out.push("gap");
    out.push(value);
  }
  return out;
}
