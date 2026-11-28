# `frontend/src/app/resources/[id]/page.tsx`

## Purpose
Published resource detail, inline file preview/download, interaction, reporting, and related-resource discovery page at `/resources/[id]` (`RES1-7`, `MOD5`, `UPL7`, `NOTF4`, `SEC5`, `SEC7`). Displays complete course/term/instructor/uploader metadata, embeds `<PreviewViewer />` for clean-bucket PDF/image previews and short-lived downloads, provides optimistic bookmark, helpful-vote, and course-follow toggles, handles duplicate-safe resource reporting with auto-hide awareness, and lists same-course related resources inside `<AppShell />`.

**Architectural & Contradiction Reconciliation**:
- **Prevents unpublished file-download 404s (`PreviewViewer.tsx.md`, `20261125000500`)**: Passes `allowActions={detail.status === "published"}` (rather than `detail.status === "published" || detail.is_owner`) to `<PreviewViewer />`, because `app_private.require_downloadable_file()` strictly requires `resources.status = 'published'` and `PreviewViewer` auto-requests `disposition: "inline"` on mount when `allowActions` is true. Non-published or editing owners manage metadata and replacement revisions via the `"Edit / Replace Resource"` link to `/contribute?draft=${detail.id}` (`UPL7`).
- **Single authoring entrypoint (`contribute/page.tsx.md` vs `UploadForm.tsx.md`)**: Rather than duplicating `<UploadForm />` drawers inside `/resources/[id]`, owner metadata edits (`"metadata_only"`) and revision replacements (`"replace_revision"`) route to `/contribute?draft=${detail.id}`, keeping the detail route lightweight (`PER2`).
- **Complete account-state error parity (`AppShell.tsx.md`, `client.ts.md`)**: Handles `401 unauthorized`, `403 email_not_verified`, `403 profile_incomplete`, and `403 account_suspended` consistently via `router.replace(...)`.

## Imports
- `"use client"` directive at top of file.
- `import { useCallback, useEffect, useState, type FormEvent } from "react"`
- `import Link from "next/link"`
- `import { useParams, useRouter } from "next/navigation"`
- `import { AlertCircle, Bell, BellOff, Bookmark, Calendar, CheckCircle2, Download, Edit3, Flag, Loader2, Tag as TagIcon, ThumbsUp, User, X } from "lucide-react"`
- `import { AppShell } from "@/components/layout/AppShell"`
- `import { PreviewViewer } from "@/components/resource/PreviewViewer"`
- `import { formatTermLabel } from "@/components/resource/ResourceCard"`
- `import { api, ApiError } from "@/lib/api/client"`
- `import type { DownloadURLResponse, RelatedResource, ReportCategory, ResourceDetail } from "@/lib/api/types"`

## Exports
```tsx
export default function ResourceDetailPage(): React.JSX.Element;
```

Internal constants & helpers:
```ts
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const REPORT_CATEGORY_OPTIONS: ReadonlyArray<{ value: ReportCategory; label: string }> = [
  { value: "wrong_course", label: "Wrong course / offering" },
  { value: "duplicate", label: "Duplicate resource" },
  { value: "broken_file_or_link", label: "Broken file or external link" },
  { value: "copyright", label: "Copyright violation" },
  { value: "inappropriate", label: "Inappropriate content" },
  { value: "other", label: "Other (details required)" },
];

function isValidUuid(value: unknown): value is string;
```

## Connections to Other Files
- Wrapped in `<AppShell>` (`frontend/src/components/layout/AppShell.tsx`).
- Embeds `<PreviewViewer />` (`frontend/src/components/resource/PreviewViewer.tsx`) and imports `formatTermLabel` (`frontend/src/components/resource/ResourceCard.tsx`).
- Calls `frontend/src/lib/api/client.ts`:
  - `api.resources.getDetail(id, { signal })`, `api.resources.listRelated(id, 6, { signal })` (`services/resource/internal/handler/resource.go`)
  - `api.resources.addBookmark(id)`, `api.resources.removeBookmark(id)`, `api.resources.addHelpfulVote(id)`, `api.resources.removeHelpfulVote(id)`, `api.resources.createReport(id, input)` (`services/resource/internal/handler/interaction.go`)
  - `api.notifications.listCourseFollows({ page: 1, per_page: 100 }, { signal })`, `api.notifications.followCourse(courseId)`, `api.notifications.unfollowCourse(courseId)` (`services/moderation-search/internal/handler/notification.go`).
- Consumes `ResourceDetail`, `RelatedResource`, `ReportCategory`, and `DownloadURLResponse` from `frontend/src/lib/api/types.ts`.
- Links to:
  - `/search?course_id=${detail.course_id}` (course breadcrumb) and `/search?q=${encodeURIComponent(tag.name)}` (tag pills) (`frontend/src/app/search/page.tsx`)
  - `/users/${detail.uploader_id}` (`frontend/src/app/users/[id]/page.tsx`)
  - `/contribute?draft=${detail.id}` (`frontend/src/app/contribute/page.tsx`) when `detail.is_owner === true` (`UPL7`)
  - `/resources/${relatedItem.id}` (same-course related resources `RES7`).

## Endpoints / Logic Owned
- **API Endpoints Consumed**:
  | Method | Path | Purpose | Success Status & Response Shape |
  |---|---|---|---|
  | `GET` | `/api/v1/resources/{id}` | Load full resource detail & caller flags | `200 OK` -> `ResourceDetail` |
  | `GET` | `/api/v1/resources/{id}/related?limit=6` | Load up to 6 same-course published resources | `200 OK` -> `ItemsResponse<RelatedResource>` |
  | `POST` | `/api/v1/resources/{id}/files/{fileId}/download-url` | Issue clean-bucket signed preview/download URL (via `<PreviewViewer />`) | `201 Created` -> `DownloadURLResponse` |
  | `PUT` | `/api/v1/resources/{id}/bookmark` | Add personal bookmark (idempotent) | `200 OK` -> `BookmarkStatusResponse` |
  | `DELETE` | `/api/v1/resources/{id}/bookmark` | Remove personal bookmark (idempotent) | `204 No Content` |
  | `PUT` / `DELETE` | `/api/v1/resources/{id}/helpful` | Toggle reversible helpful vote | `200 OK` -> `HelpfulVoteResult` |
  | `POST` | `/api/v1/resources/{id}/reports` | Submit distinct resource report | `201 Created` -> `ReportResult` |
  | `GET` | `/api/v1/me/course-follows?page=1&per_page=100` | Check initial course-follow state | `200 OK` -> `ListResponse<CourseFollowItem>` |
  | `PUT` / `DELETE` | `/api/v1/courses/{id}/follow` | Follow / unfollow course | `204 No Content` |
- **Resource & Related Data Loading**:
  - Reads `id` from `useParams<{ id: string }>()`; if `!isValidUuid(id)`, renders an invalid/not-found resource state immediately without making API requests.
  - Uses an `AbortController` tied to `id` in `useEffect` so rapid route transitions cancel stale fetches.
  - Fetches `api.resources.getDetail(id, { signal })` and concurrently (`Promise.allSettled`) fetches `api.resources.listRelated(id, 6, { signal })` and `api.notifications.listCourseFollows({ page: 1, per_page: 100 }, { signal })` (computing `isFollowingCourse = follows.items.some((f) => f.course_id === detail.course_id)`).
- **Metadata & Attribution Display (`RES1`, `PROF6`, `SEC7`)**:
  - Renders `detail.title`, `detail.resource_type_name`, `detail.course_code`, `detail.course_title`, `detail.school_abbreviation`, `formatTermLabel(detail.term_season, detail.term_year)` (`"Not sure"` when absent), `detail.instructor_name ?? "Not sure"`, optional `detail.description`, and `detail.tags` (`TagRef[]`).
  - Renders `detail.uploader_name` and optional `detail.uploader_year_tag` badge linked to `/users/${detail.uploader_id}` (never displays uploader email `SEC7`).
  - Displays live counters (`helpful_count`, `bookmark_count`, `download_count`) and non-published owner/moderator status banner when `detail.status !== "published"`.
  - When `detail.is_owner`, shows `"Edit / Replace Resource"` link to `/contribute?draft=${detail.id}` (`UPL7`).
- **Preview & Clean-Bucket Download (`RES2`, `RES3`, `CHK7`, `SEC5`)**:
  - Delegates file list, inline `<iframe>`/`<img>` preview, external link safety check, and signed 5-minute download triggers to `<PreviewViewer resourceId={detail.id} contentKind={detail.content_kind} files={detail.files} linkUrl={detail.link_url} allowActions={detail.status === "published"} onDownloadIssued={handleDownloadIssued} />`.
  - `handleDownloadIssued(_res: DownloadURLResponse)` increments local `detail.download_count` by `1` immediately when a download/preview URL is issued.
- **Optimistic Bookmarks, Helpful Votes & Course Follow (`RES4`, `RES5`, `NOTF4`)**:
  - `handleToggleBookmark`: disabled when `detail.status !== "published"` or `pendingBookmark`; optimistically toggles `is_bookmarked` and adjusts `bookmark_count` (`Math.max(0, prev + (next ? 1 : -1))`), calling `addBookmark`/`removeBookmark` and rolling back on error.
  - `handleToggleHelpful`: disabled when `detail.status !== "published"` or `pendingVote`; optimistically toggles `has_voted_helpful` and adjusts `helpful_count`, calling `addHelpfulVote`/`removeHelpfulVote` and reconciling authoritative `res.has_voted_helpful` and `res.helpful_count`.
  - `handleToggleFollowCourse`: invokes `followCourse(detail.course_id)` / `unfollowCourse(detail.course_id)` with in-flight guard (`pendingFollow`) and optimistic rollback on error.
- **Resource Reporting Modal (`RES6`, `MOD5`)**:
  - Opens report modal (`reportOpen = true`) when `"Report"` is clicked (disabled with `"Reported"` badge when `detail.has_reported === true` or `detail.status !== "published"`).
  - Validates `category` in `REPORT_CATEGORY_OPTIONS`; requires non-empty trimmed `details` (`1..500` chars) when `category === "other"`, and enforces `maxLength={500}` across all categories (matching `ResourceService.CreateReport`).
  - Submits `api.resources.createReport(detail.id, { category, details: trimmed || undefined })`.
  - Marks `detail.has_reported = true` on success; if `result.auto_hidden === true` (`MOD5`: 3rd distinct report threshold reached), updates local `detail.status = "hidden"` and displays a clear notice that the resource has been automatically hidden pending moderator review.

## DB Tables & Columns Touched
- None directly from browser; consumes HTTP endpoints backed by:
  - `public.resources` (`id`, `uploader_id`, `offering_id`, `resource_type_id`, `title`, `description`, `status`, `current_revision_id`, `published_at`, `updated_at`)
  - `public.resource_revisions` (`id`, `resource_id`, `content_kind`, `link_url`)
  - `public.resource_files` (`id`, `revision_id`, `slot`, `original_name`, `byte_size`, `storage_state`, `upload_completed_at`, `detected_format`, `sha256`, `antivirus_result`, `check_status`, `extracted_pages`, `duplicate_of_file_id`, `created_at`)
  - `public.resource_tags` (`resource_id`, `tag_id`), `public.tags` (`id`, `name`)
  - `public.course_offerings` (`id`, `course_id`, `term_id`, `instructor_id`), `public.courses` (`id`, `school_id`, `code`, `title`, `is_active`), `public.schools` (`id`, `abbreviation`), `public.terms` (`id`, `season`, `year`), `public.instructors` (`id`, `name`), `public.resource_types` (`id`, `name`), `public.profile_directory` (`id`, `display_name`, `year_tag`)
  - `public.bookmarks` (`user_id`, `resource_id`, `created_at`), `public.helpful_votes` (`user_id`, `resource_id`, `created_at`), `public.resource_reports` (`user_id`, `resource_id`, `reason`, `created_at`), `public.resource_downloads` (`id`, `user_id`, `file_id`, `created_at`, `expires_at`)
  - `public.platform_settings` (`report_hide_threshold`), `public.audit_log` (`entity_type`, `entity_id`, `action`, `reason`), `public.event_outbox`, `public.resource_search_documents` (updated atomically on auto-hide via `resource_reports_auto_hide`, `resources_outbox`, and `resources_search` triggers)
  - `public.course_follows` (`user_id`, `course_id`, `created_at`).

## Error Handling
- Ignores `AbortError` when route navigation cancels an in-flight fetch.
- `ApiError` account gates:
  - `401 unauthorized` -> `router.replace(\`/login?next=${encodeURIComponent(\`/resources/${id}\`)}\`)`
  - `403 email_not_verified` -> `router.replace("/login?verify=1")`
  - `403 profile_incomplete` -> `router.replace("/onboarding")`
  - `403 account_suspended` -> `router.replace("/profile?suspended=1")`
  - `403 forbidden` -> renders concise access-denied notice with `"Back to Search"` link.
- `ApiError` `404 not_found` -> renders a clean `"Resource unavailable or not found"` card with a `"Back to Search"` (`/search`) link (handles unpublished, hidden, or deleted resources cleanly).
- `ApiError` `409 conflict` on `createReport` (duplicate report) -> updates `has_reported = true`, closes modal, and informs `"You have already reported this resource."`.
- `ApiError` `422 validation_error` on `createReport` -> renders inline error inside the report modal without losing typed details.
- `ApiError` `429 rate_limited` -> displays rate-limit notice with `retryAfterSeconds`.
- Transient `500`/`503`/network errors on primary `getDetail` render an inline retry card; related-resource and initial follow-list fetch failures degrade gracefully without blocking the primary resource view.

## Config / Env Vars
- None directly (uses `NEXT_PUBLIC_API_URL` via `frontend/src/lib/api/client.ts` and CSP storage origins via `frontend/next.config.ts`).

## Test Notes
- Component tests (`src/app/resources/[id]/page.test.tsx` via Vitest + `@testing-library/react` with mocked `api` and `next/navigation`):
  - Malformed UUID param renders not-found state without calling `api.resources.getDetail`.
  - `404 not_found` from `getDetail` displays `"Resource unavailable or not found"` and link to `/search`.
  - Renders course/term/instructor (`"Not sure"` when null), uploader year tag, `<PreviewViewer allowActions={true} />` when `published` (and `allowActions={false}` when `is_owner` views `pending_review`), and related same-course resources (`res.items`).
  - Clicking Helpful / Bookmark toggles optimistic state, reconciles `helpful_count`, and rolls back on `ApiError`.
  - Report modal blocks `"other"` submission without details, submits valid report (`createReport`), sets `"Reported"` state, and displays auto-hidden banner when `result.auto_hidden === true`.
  - Owner view (`is_owner: true`) displays `"Edit / Replace Resource"` link to `/contribute?draft=<id>`.
