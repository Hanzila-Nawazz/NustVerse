# `frontend/src/app/notifications/page.tsx`

## Purpose
Student notification inbox, unread state management, email opt-out preferences, and followed-courses management page served at `/notifications` (`NOTF1-6`, `PER4`, `20261125000600`). Wrapped in `<AppShell>`, hydrates the notification inbox, email preference, and followed-courses panels in parallel, formats workflow and course-follow notifications with safe deep links (gracefully handling permanently deleted resources whose `resource_id` is omitted), synchronizes `AppShell`'s unread bell counter via `NOTIFICATIONS_UPDATED_EVENT`, and provides optimistic mark-read, preference toggle (`NOTF6`), and course-unfollow controls (`NOTF4`) with rollback on failure.

## Imports
- `"use client"` directive at top of file.
- `import { useCallback, useEffect, useState } from "react"`
- `import Link from "next/link"`
- `import { useRouter } from "next/navigation"`
- `import { AlertCircle, Bell, BellOff, Check, CheckCheck, ChevronLeft, ChevronRight, Loader2, Mail, MailX, Trash2 } from "lucide-react"`
- `import { AppShell, NOTIFICATIONS_UPDATED_EVENT } from "@/components/layout/AppShell"`
- `import { api, ApiError } from "@/lib/api/client"`
- `import type { CourseFollowItem, NotificationItem, NotificationPreferences, PageMeta } from "@/lib/api/types"`

## Exports
```tsx
export default function NotificationsPage(): React.JSX.Element;
```

Internal helpers & types:
```ts
interface NotificationCopy {
  title: string;
  description: string;
  href: string | null;
  tone: "info" | "success" | "warning" | "danger";
}

function formatNotificationCopy(item: NotificationItem): NotificationCopy;
function formatRelativeTimestamp(iso: string): string;
```

## Connections to Other Files
- Wrapped in `<AppShell>` and imports `NOTIFICATIONS_UPDATED_EVENT` (`"nustverse:notifications-updated"`) from `frontend/src/components/layout/AppShell.tsx`.
- Calls `frontend/src/lib/api/client.ts` (routed via Kong `infra/kong/kong.yml` -> `services/moderation-search/internal/router/router.go` -> `services/moderation-search/internal/handler/notification.go`):
  - `api.notifications.list({ unread_only, page, per_page: 20 }, { signal })`
  - `api.notifications.markRead(id)`
  - `api.notifications.markAllRead()`
  - `api.notifications.getPreferences({ signal })`
  - `api.notifications.updatePreferences({ email_enabled })`
  - `api.notifications.listCourseFollows({ page: followsPage, per_page: 20 }, { signal })`
  - `api.notifications.unfollowCourse(courseId)`
- Consumes `NotificationItem`, `NotificationPreferences`, `CourseFollowItem`, and `PageMeta` from `frontend/src/lib/api/types.ts`.
- Aligns with notification kinds emitted by `services/notification-worker/internal/consumer/event_handler.go`:
  - `"resource_pending_review"`, `"resource_published"`, `"resource_changes_requested"`, `"resource_rejected"`, `"resource_hidden"`, `"resource_archived"`, `"resource_check_failed"`, `"moderator_queue_item"`, `"followed_course_published"`.
- Deep-links to:
  - `/resources/[id]` (`frontend/src/app/resources/[id]/page.tsx`)
  - `/contribute?draft=[id]` (`frontend/src/app/contribute/page.tsx`)
  - `/moderator` (`frontend/src/app/moderator/page.tsx`)
  - `/search?course_id=[id]` (`frontend/src/app/search/page.tsx`).

## Endpoints / Logic Owned
- **API Endpoints Consumed**:
  | Method | Path | Query / Request Body | Success Status & Response Shape |
  |---|---|---|---|
  | `GET` | `/api/v1/me/notifications` | `?unread_only=<bool>&page=<int>&per_page=20` | `200 OK` -> `ListResponse<NotificationItem>` (`{ items, pagination }`) |
  | `POST` | `/api/v1/me/notifications/{id}/read` | None | `204 No Content` |
  | `POST` | `/api/v1/me/notifications/read-all` | None | `200 OK` -> `{ marked_count: number }` |
  | `GET` | `/api/v1/me/notification-preferences` | None | `200 OK` -> `{ user_id: string, email_enabled: boolean }` |
  | `PUT` | `/api/v1/me/notification-preferences` | `{ email_enabled: boolean }` | `200 OK` -> `{ user_id: string, email_enabled: boolean }` |
  | `GET` | `/api/v1/me/course-follows` | `?page=<int>&per_page=20` | `200 OK` -> `ListResponse<CourseFollowItem>` (`{ items, pagination }`) |
  | `DELETE` | `/api/v1/courses/{id}/follow` | None | `204 No Content` |

- **Parallel Initial Hydration & Aborted Refetches**:
  - On mount (with an `AbortController` cleaned up on unmount), runs `Promise.allSettled` for `api.notifications.list({ unread_only: false, page: 1, per_page: 20 })`, `api.notifications.getPreferences()`, and `api.notifications.listCourseFollows({ page: 1, per_page: 20 })`.
  - Subsequent inbox filter/page changes or followed-course page changes cancel prior in-flight fetches for that panel via `AbortController` so rapid clicks never render stale pages.
- **Inbox Filtering, Pagination & Safe Copy Formatting (`NOTF1`, `NOTF3`, `NOTF4`, `NOTF5`, `PER4`)**:
  - Toggling `unreadOnly` (`"All"` vs `"Unread only"`) resets `page` to `1` and fetches `api.notifications.list({ unread_only: unreadOnly, page: 1, per_page: 20 })`.
  - Pagination controls (`20`/page) enable Previous (`page > 1`) and Next (`pagination.has_more === true`).
  - `formatNotificationCopy(item)` safely builds title, course/resource subtitle (`item.course_code`, `item.resource_title ?? "Deleted resource"`), visual tone, and optional `href`:
    - `"resource_published"` -> `"Your contribution was published"` -> `item.resource_id ? \`/resources/${item.resource_id}\` : null` (`tone: "success"`).
    - `"resource_changes_requested"` -> `"Changes requested on your contribution"` -> `item.resource_id ? \`/contribute?draft=${item.resource_id}\` : null` (`tone: "warning"`).
    - `"resource_rejected"` -> `"Your contribution was rejected"` -> `item.resource_id ? \`/contribute?draft=${item.resource_id}\` : null` (`tone: "danger"`).
    - `"resource_check_failed"` -> `"Automated file check failed"` -> `item.resource_id ? \`/contribute?draft=${item.resource_id}\` : null` (`tone: "danger"`).
    - `"resource_pending_review"` -> `"File checks passed; queued for moderation"` -> `item.resource_id ? \`/contribute?draft=${item.resource_id}\` : null` (`tone: "info"`).
    - `"resource_hidden"` / `"resource_archived"` -> `"Resource status updated"` -> `item.resource_id ? \`/contribute?draft=${item.resource_id}\` : null` (`tone: "warning"`).
    - `"moderator_queue_item"` -> `"New resource awaiting moderation"` -> `"/moderator"` (`tone: "info"`).
    - `"followed_course_published"` -> `` `New resource in ${item.course_code ?? "followed course"}` `` -> `item.resource_id ? \`/resources/${item.resource_id}\` : null` (`tone: "success"`).
    - Default fallback for unknown future `kind` -> `"Notification update"` -> `item.resource_id ? \`/resources/${item.resource_id}\` : null` (`tone: "info"`).
    - When `href === null` (e.g., resource permanently removed by admin per `ADM3`), renders plain non-clickable text with a `"Resource removed"` indicator instead of a broken `/resources/undefined` link.
- **Read-State Synchronization (`NOTF5`)**:
  - `handleMarkRead(item)`: if `!item.is_read`, optimistically marks `is_read: true` and `read_at: new Date().toISOString()` (or removes the row when `unreadOnly === true`, stepping back to `page - 1` if removing the last item on `page > 1`), calls `api.notifications.markRead(item.id)`, and dispatches `window.dispatchEvent(new Event(NOTIFICATIONS_UPDATED_EVENT))` so `AppShell` updates its unread counter. Clicking a notification's link invokes `handleMarkRead(item)` when unread.
  - `handleMarkAllRead()`: calls `api.notifications.markAllRead()`, sets all visible items to read (or clears list and resets `page` to `1` if `unreadOnly === true`), and dispatches `NOTIFICATIONS_UPDATED_EVENT`.
- **Email Opt-Out Preference (`NOTF6`)**:
  - Renders an accessible `role="switch"` toggle (`aria-checked={preferences.email_enabled}`) labeled `"Email notifications for rejections, change requests & digests"`.
  - Toggling calls `api.notifications.updatePreferences({ email_enabled: !preferences.email_enabled })` optimistically with rollback on `ApiError`, and explicitly clarifies that in-app inbox notifications remain enabled when email delivery is opted out.
- **Followed Courses Manager (`NOTF4`)**:
  - Displays paginated `courseFollows` (`course_code`, `course_title`, `school_abbreviation`, `followed_at`) with links to `/search?course_id=${course.course_id}` and `"Unfollow"` buttons calling `api.notifications.unfollowCourse(course.course_id)` optimistically with rollback on `ApiError` (and page decrement if unfollowing the last item on `followsPage > 1`).

## DB Tables & Columns Touched
None directly from the browser; backed via HTTP endpoints by `services/moderation-search/internal/repository/notification_repo.go`:
- `public.notifications` (`id`, `user_id`, `event_id`, `kind`, `created_at`, `read_at`)
- `public.notification_preferences` (`user_id`, `email_enabled`)
- `public.course_follows` (`user_id`, `course_id`, `created_at`)
- `public.event_outbox` (`id`, `topic`, `entity_id`, `payload`), `public.resources` (`id`, `offering_id`, `title`), `public.course_offerings` (`id`, `course_id`), `public.courses` (`id`, `school_id`, `code`, `title`), and `public.schools` (`id`, `abbreviation`).

## Error Handling
- `ApiError` `401 unauthorized` -> `router.replace("/login?next=/notifications")`.
- `ApiError` `403 email_not_verified` -> `router.replace("/login?verify=1")`.
- `ApiError` `403 profile_incomplete` -> `router.replace("/onboarding")`.
- `ApiError` `403 account_suspended` -> `router.replace("/profile?suspended=1")`.
- `ApiError` `429 rate_limited` -> renders dismissible cooldown banner using `err.retryAfterSeconds`.
- Optimistic mutations (`markRead`, `markAllRead`, `updatePreferences`, `unfollowCourse`) roll back local state on `ApiError` (except `404 not_found` on `markRead`, which refreshes the inbox list) and display a dismissible inline error banner.
- Partial `Promise.allSettled` failure (e.g., preferences or course-follows fetch fails while inbox succeeds) renders a section-scoped inline retry alert without hiding loaded inbox items.

## Config / Env Vars
- None directly; consumes `NEXT_PUBLIC_API_URL` via `frontend/src/lib/api/client.ts` (`resolveApiBaseUrl`).

## Test Notes
- Component tests (`src/app/notifications/page.test.tsx` via Vitest + `@testing-library/react` with mocked `api` and `next/navigation`):
  - Renders unread and read items with deep links (`/resources/<id>` for `"followed_course_published"`, `/contribute?draft=<id>` for `"resource_changes_requested"`, `/moderator` for `"moderator_queue_item"`).
  - Item with missing `resource_id` (deleted resource) renders non-clickable `"Resource removed"` state rather than `/resources/undefined`.
  - Toggling `"Unread only"` resets `page` to `1` and calls `api.notifications.list({ unread_only: true, page: 1, per_page: 20 })`.
  - Clicking `"Mark as read"` calls `api.notifications.markRead(id)` and dispatches `"nustverse:notifications-updated"`; rolls back state on `500` error.
  - Clicking `"Mark all read"` calls `api.notifications.markAllRead()`, marks all visible rows read, and dispatches `"nustverse:notifications-updated"`.
  - Toggling email preference calls `api.notifications.updatePreferences({ email_enabled: false })` and rolls back on `ApiError`.
  - Clicking `"Unfollow"` calls `api.notifications.unfollowCourse(courseId)` and removes the course from the followed list on success.
