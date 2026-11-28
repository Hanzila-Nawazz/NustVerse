# `frontend/src/app/(app)/resources/[resourceId]/page.tsx`

## Purpose
Published resource detail, clean-bucket inline preview and download, student interaction (bookmark, reversible helpful vote, duplicate-safe report with auto-hide awareness), course follow toggle, and same-course related-resource discovery workspace served at `/resources/[id]` (`RES1-7`, `CAT3`, `MOD5`, `UPL7`, `NOTF4`, `CHK7`, `SEC5`, `SEC7`). Displays complete course/term/instructor/uploader metadata, embeds `<PreviewViewer />`, manages optimistic bookmark/vote/follow mutations, and routes owners to `/contribute?draft=<id>` for metadata edits or revision replacement.

**Architectural & Contradiction Reconciliation**:
- **Route-group & dynamic-segment collision (`(app)/resources/[resourceId]` vs `resources/[id]`)**: In Next.js App Router, `(app)` is a route group omitted from URLs, so `frontend/src/app/(app)/resources/[resourceId]/page.tsx` and `frontend/src/app/resources/[id]/page.tsx` both map to `/resources/<uuid>` and **cannot coexist** (Next.js also forbids differing dynamic parameter names `[resourceId]` vs `[id]` at the same URL segment). Per `blueprint/CHECKLIST.md`, `frontend/src/components/layout/AppShell.tsx`, `frontend/src/components/resource/ResourceCard.tsx`, `frontend/src/middleware.ts`, and `frontend/src/app/resources/[id]/page.tsx.md`, **`frontend/src/app/resources/[id]/page.tsx`** (`useParams<{ id: string }>()`) is canonical. If `(app)` route-group folders are chosen instead, `frontend/src/app/resources/[id]/page.tsx` must be deleted, this file reads `useParams<{ resourceId: string }>()`, and outer `<AppShell>` is omitted if `(app)/layout.tsx` provides it.
- **Fixes 5 contradictions from the earlier thin stub**:
  1. **Replaces raw `resource.getDownloadURL` + `<iframe>` with `<PreviewViewer />` (`RES2`, `RES3`, `CHK7`, `SEC5`)**: Delegates clean-bucket signed URL fetching (`POST /api/v1/resources/{id}/files/{fileId}/download-url`), inline eligibility (`pdf`, `jpg`, `png` only; `.docx`/`.pptx`/`.xlsx`/`.zip` download-only), XSS-safe link validation, and 5-minute signed URL expiry tracking to `frontend/src/components/resource/PreviewViewer.tsx`. Never exposes quarantine files.
  2. **Canonical API client & DTOs (`client.ts`, `types.ts`)**: Uses `api.resources.{getDetail, listRelated, addBookmark, removeBookmark, addHelpfulVote, removeHelpfulVote, createReport}` and `api.notifications.{listCourseFollows, followCourse, unfollowCourse}` instead of deprecated `frontend/src/lib/api/resource.ts`.
  3. **Handles `"Not sure"` offerings & privacy rules (`CAT3`, `SEC7`)**: Uses `formatTermLabel(detail.term_season, detail.term_year)` (`"Not sure"` when null) and `detail.instructor_name ?? "Not sure"`, renders `detail.uploader_name` + `detail.uploader_year_tag` linked to `/users/${detail.uploader_id}`, and never exposes uploader email.
  4. **Adds Report modal with `auto_hidden` (`RES6`, `MOD5`)**: Validates the 6 report categories (`wrong_course`, `duplicate`, `broken_file_or_link`, `copyright`, `inappropriate`, `other` with required details `<= 500` chars), handles `409` duplicate reports, and updates local `detail.status = "hidden"` when `result.auto_hidden === true` (3rd distinct report threshold).
  5. **Adds course follow & owner edit/replace shortcuts (`NOTF4`, `UPL7`)**: Allows following/unfollowing `detail.course_id` and displays `"Edit / Replace Resource"` -> `/contribute?draft=${detail.id}` when `detail.is_owner === true`.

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
- `import type { RelatedResource, ReportCategory, ResourceDetail } from "@/lib/api/types"`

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
- Wrapped in `<AppShell>` (`frontend/src/components/layout/AppShell.tsx`) rather than legacy `(app)/layout.tsx` (omit outer `<AppShell>` only if `(app)/layout.tsx` provides it).
- Protected at edge by `frontend/src/middleware.ts` (`AUTH4`, `PROF1`).
- Embeds `<PreviewViewer />` (`frontend/src/components/resource/PreviewViewer.tsx`) and imports `formatTermLabel` (`frontend/src/components/resource/ResourceCard.tsx`).
- Calls `frontend/src/lib/api/client.ts` (consuming contracts from `frontend/src/lib/api/types.ts`):
  - `api.resources.getDetail(resourceId)`, `api.resources.listRelated(resourceId, 6)`, `api.resources.createDownloadUrl` (via `<PreviewViewer />`) -> `services/resource/internal/handler/resource.go`
  - `api.resources.addBookmark`, `removeBookmark`, `addHelpfulVote`, `removeHelpfulVote`, `createReport` -> `services/resource/internal/handler/interaction.go`
  - `api.notifications.listCourseFollows`, `followCourse`, `unfollowCourse` -> `services/moderation-search/internal/handler/notification.go`.
- Links to `/search?course_id=<course_id>`, `/search?q=<tag>`, `/users/<uploader_id>`, `/contribute?draft=<id>`, and `/resources/<related_id>`.

## Endpoints / Logic Owned
- **Route Parameter Validation & Initial Hydration**:
  - Reads `resourceId` via `useParams<{ resourceId: string }>()`; validates via `isValidUuid(resourceId)` before issuing requests (renders invalid/not-found card immediately if malformed).
  - Fetches `api.resources.getDetail(resourceId)` (`GET /api/v1/resources/{id}`) and concurrently (`Promise.allSettled`) loads `api.resources.listRelated(resourceId, 6)` (`GET /api/v1/resources/{id}/related`) and `api.notifications.listCourseFollows({ page: 1, per_page: 100 })`.
- **Metadata, Attribution & Owner Controls (`RES1`, `CAT3`, `PROF6`, `UPL7`, `SEC7`)**:
  - Renders `detail.title`, `detail.resource_type_name`, `detail.course_code`, `detail.course_title`, `detail.school_abbreviation`, `formatTermLabel(detail.term_season, detail.term_year)` (`"Not sure"` if absent), `detail.instructor_name ?? "Not sure"`, optional `detail.description`, `detail.tags`, `detail.helpful_count`, `detail.bookmark_count`, `detail.download_count`, and uploader link `/users/${detail.uploader_id}` with `detail.uploader_name` + `detail.uploader_year_tag` (no email).
  - Displays non-published banner when `detail.status !== "published"` (owner/moderator view) and `"Edit / Replace Resource"` link to `/contribute?draft=${detail.id}` when `detail.is_owner === true`.
- **Preview & Clean-Bucket Downloads (`RES2`, `RES3`, `CHK7`, `SEC5`)**:
  - Passes `resourceId={detail.id}`, `contentKind={detail.content_kind}`, `files={detail.files}`, `linkUrl={detail.link_url}`, `allowActions={detail.status === "published" || detail.is_owner}` into `<PreviewViewer />`. Download/inline URLs are requested only on user click / inline preview load (`<= 5m` TTL).
- **Optimistic Bookmarks, Helpful Votes & Course Follow (`RES4`, `RES5`, `NOTF4`)**:
  - Optimistically toggles `is_bookmarked` / `has_voted_helpful` and counters when `detail.status === "published"`, reconciling authoritative server counts (`HelpfulVoteResult`) and rolling back on `ApiError`.
  - Toggles course follow (`followCourse` / `unfollowCourse`) on `detail.course_id`.
- **Duplicate-Safe Reporting Modal (`RES6`, `MOD5`)**:
  - Disabled when `detail.has_reported === true` or `detail.status !== "published"`.
  - Validates `category` and requires trimmed `details` (`1..500` chars) when `category === "other"`, calling `api.resources.createReport(detail.id, { category, details })`.
  - Sets `has_reported = true`; if `result.auto_hidden === true`, updates `detail.status = "hidden"` and shows the auto-hidden moderation banner.

## DB Tables & Columns Touched
None directly from browser; consumes Kong-fronted endpoints backed by:
- `public.resources`, `public.resource_revisions`, `public.resource_files`, `public.resource_tags`, `public.tags`, `public.course_offerings`, `public.courses`, `public.schools`, `public.terms`, `public.instructors`, `public.resource_types`, `public.profile_directory`
- `public.resource_downloads` (`id`, `user_id`, `file_id`, `created_at`, `expires_at`)
- `public.bookmarks` (`user_id`, `resource_id`, `created_at`), `public.helpful_votes` (`user_id`, `resource_id`, `created_at`), `public.resource_reports` (`user_id`, `resource_id`, `reason`, `created_at`)
- `public.audit_log`, `public.course_follows` (`user_id`, `course_id`, `created_at`).

## Error Handling
- `ApiError` `401` -> `/login?next=/resources/${encodeURIComponent(resourceId)}`; `403 profile_incomplete` -> `/onboarding`; `403 account_suspended` -> `/profile?suspended=1`.
- `ApiError` `404 not_found` -> renders `"Resource unavailable or not found"` card with `<Link href="/search">Back to Search</Link>`.
- `ApiError` `409 conflict` on `createReport` -> marks `has_reported = true` and informs `"You have already reported this resource."`.
- `ApiError` `422 validation_error` -> keeps report modal open with inline field error; `429 rate_limited` -> displays cooldown notice with `retryAfterSeconds`.
- Related-resource or follow-list failures degrade gracefully without hiding the primary resource view.

## Config / Env Vars
- None directly (relies on `NEXT_PUBLIC_API_URL` via `frontend/src/lib/api/client.ts`).

## Test Notes
- Component tests (`src/app/(app)/resources/[resourceId]/page.test.tsx` via Vitest + `@testing-library/react` with mocked `api` and `next/navigation`):
  - Malformed `resourceId` renders not-found state without calling `api.resources.getDetail`.
  - `404 not_found` renders `"Resource unavailable or not found"` and `/search` link.
  - Renders `"Not sure"` for null term/instructor, uploader `year_tag`, `<PreviewViewer />`, and related resources.
  - Helpful / Bookmark toggles reconcile server counts and roll back on `ApiError`.
  - Report modal blocks `"other"` without details, submits valid report, handles `409` duplicate report, and displays auto-hidden banner when `auto_hidden === true`.
  - Owner view (`is_owner: true`) displays `"Edit / Replace Resource"` link to `/contribute?draft=<id>`.
