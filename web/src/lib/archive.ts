import type { ResourceStatus } from "./api-types";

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
  draft: "DRAFT",
  processing: "PROCESSING",
  pending_review: "IN REVIEW",
  published: "PUBLISHED",
  changes_requested: "CHANGES REQUESTED",
  rejected: "REJECTED",
  hidden: "HIDDEN",
  archived: "ARCHIVED",
  check_failed: "CHECK FAILED",
};
