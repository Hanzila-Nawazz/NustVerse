import type { Notification, ResourceStatus } from "./api-types";
import { statusLabels } from "./archive";

export const notificationsChanged = "nustverse:notifications-changed";

/**
 * Inbox kinds written by the notification worker:
 * `resource_<status>` for the uploader, `followed_course_published` for
 * course followers and `moderator_queue_item` for reviewers. Older rows may
 * use `status` with the state in the payload.
 */
export type NotificationTone = "published" | "changes" | "rejected" | "course" | "review" | "other";

function eventStatus(item: Notification): string | undefined {
  if (item.kind.startsWith("resource_")) return item.kind.slice("resource_".length);
  const state = item.payload.status ?? item.payload.to;
  return item.kind === "status" && typeof state === "string" ? state : undefined;
}

const requestNames: Record<string, string> = {
  school_change: "school change", batch_correction: "admission year change", account_issue: "account help",
  feedback: "feedback", other: "support", course: "course", instructor: "instructor", term: "term", resource_type: "file type",
};

/** True when a support or catalogue request of the reader was decided. */
export function isRequestNotification(item: Notification) {
  return item.kind === "request_approved" || item.kind === "request_rejected";
}

/** True for notifications about the reader's own uploads. */
export function isUploadNotification(item: Notification) {
  return eventStatus(item) !== undefined;
}

/** True for new material in a followed course. */
export function isCourseNotification(item: Notification) {
  return item.kind === "followed_course_published";
}

export function notificationTone(item: Notification): NotificationTone {
  if (isCourseNotification(item)) return "course";
  if (item.kind === "moderator_queue_item") return "review";
  if (isRequestNotification(item)) return item.kind === "request_approved" ? "published" : "rejected";
  const status = eventStatus(item);
  if (status === "published") return "published";
  if (status === "changes_requested") return "changes";
  if (status === "rejected" || status === "check_failed") return "rejected";
  return "other";
}

/** Short label for the state a notification reports, such as "Published". */
export function notificationLabel(item: Notification) {
  const state = eventStatus(item) ?? item.payload.status ?? item.payload.to;
  if (typeof state === "string" && Object.hasOwn(statusLabels, state)) {
    return statusLabels[state as ResourceStatus];
  }
  return item.kind.replaceAll("_", " ").replaceAll(".", " ");
}

/** Headline for a notification row. */
export function notificationTitle(item: Notification) {
  if (isRequestNotification(item)) {
    const request = requestNames[String(item.payload.request)] ?? "support";
    return typeof item.payload.name === "string" ? `${request} ${item.payload.name}` : request;
  }
  return item.resource_title ?? item.course_title ?? "A resource";
}

/**
 * Human sentence in three parts so the title can be set in bold:
 * before + title + after, for example "Your upload " + "Lab 3" + " was published".
 */
export function notificationSentence(item: Notification): { before: string; title: string; after: string } {
  const title = notificationTitle(item);
  if (item.payload.unavailable) return { before: "", title: "This item", after: " is no longer available" };
  if (isCourseNotification(item)) return { before: "", title, after: " was added to a course you follow" };
  if (isRequestNotification(item)) {
    const after = item.kind === "request_approved" ? " was approved" : " was not accepted";
    return typeof item.payload.name === "string" ? { before: "Your request to add ", title, after }
      : { before: "Your ", title: `${title} request`, after };
  }
  if (item.kind === "moderator_queue_item") return { before: "", title, after: " is waiting in your review queue" };
  switch (eventStatus(item)) {
    case "published": return { before: "Your upload ", title, after: " was published" };
    case "changes_requested": return { before: "A reviewer asked for changes to ", title, after: "" };
    case "rejected": return { before: "Your upload ", title, after: " was not accepted" };
    case "pending_review": return { before: "Your upload ", title, after: " is waiting for review" };
    case "check_failed": return { before: "Your upload ", title, after: " failed the file check" };
    case "hidden": return { before: "Your upload ", title, after: " was hidden" };
    case "archived": return { before: "Your upload ", title, after: " was archived" };
    default: return { before: "", title, after: `: ${notificationLabel(item).toLowerCase()}` };
  }
}

/** Plain sentence, for one-line places and screen reader labels. */
export function notificationText(item: Notification) {
  const { before, title, after } = notificationSentence(item);
  return `${before}${title}${after}`;
}

/** Muted context line, for example "MATH-351 · Numerical Analysis". */
export function notificationMeta(item: Notification) {
  return [item.course_code, item.course_title !== item.resource_title ? item.course_title : undefined]
    .filter(Boolean).join(" · ");
}

/**
 * Where a notification leads. Published material opens in the detail drawer,
 * uploads waiting on changes open the upload editor, other uploads open in My
 * uploads, review items open the review queue, and anything else tied to a course opens the course page.
 */
export type NotificationTarget =
  | { kind: "resource"; id: string }
  | { kind: "href"; href: string };

export function notificationTarget(item: Notification): NotificationTarget | undefined {
  if (item.payload.unavailable) return undefined;
  if (item.kind === "moderator_queue_item") return { kind: "href", href: "/review" };
  if (isRequestNotification(item)) return { kind: "href", href: "/profile?tab=requests" };
  if (item.resource_id) {
    const current = item.payload.status ?? item.payload.to;
    // Uploads waiting on the author open the upload editor. The detail drawer
    // loads published material only, so other uploads open in My uploads.
    if (current === "changes_requested" || current === "draft") {
      return { kind: "href", href: `/contribute?edit=${item.resource_id}` };
    }
    if (current !== undefined && current !== "published") {
      return { kind: "href", href: `/profile?tab=uploads&upload=${item.resource_id}` };
    }
    return { kind: "resource", id: item.resource_id };
  }
  if (item.course_id) return { kind: "href", href: `/courses/${item.course_id}` };
  return undefined;
}

/** "12 Dec 2026, 14:05", or "12 Dec" when `short` is set. */
export function notificationDate(value: string, short = false) {
  return new Intl.DateTimeFormat("en-GB", short ? { day: "numeric", month: "short" } : {
    day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit",
  }).format(new Date(value));
}

function startOfDay(date: Date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

const dayMs = 86_400_000;

/** Whole calendar days between the date and today, in local time. */
function daysAgo(value: string, now: Date) {
  return Math.round((startOfDay(now).getTime() - startOfDay(new Date(value)).getTime()) / dayMs);
}

export type NotificationGroup = "Today" | "Yesterday" | "Earlier this week" | "Older";

export function notificationGroup(value: string, now = new Date()): NotificationGroup {
  const days = daysAgo(value, now);
  if (days <= 0) return "Today";
  if (days === 1) return "Yesterday";
  if (days < 7) return "Earlier this week";
  return "Older";
}

/** "Just now", "12 min ago", "09:15", "Yesterday 14:20", "Mon 14:20" or "3 Nov". */
export function notificationWhen(value: string, now = new Date()) {
  const date = new Date(value);
  const minutes = Math.floor((now.getTime() - date.getTime()) / 60_000);
  const time = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit" }).format(date);
  const days = daysAgo(value, now);
  if (days <= 0) {
    if (minutes < 1) return "Just now";
    if (minutes < 60) return `${minutes} min ago`;
    return time;
  }
  if (days === 1) return `Yesterday ${time}`;
  if (days < 7) return `${new Intl.DateTimeFormat("en-GB", { weekday: "short" }).format(date)} ${time}`;
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric", month: "short", ...(date.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }),
  }).format(date);
}

/** Monday 00:00 of the current week, local time. */
export function startOfWeek(now = new Date()) {
  const today = startOfDay(now);
  return new Date(today.getTime() - ((today.getDay() + 6) % 7) * dayMs);
}
