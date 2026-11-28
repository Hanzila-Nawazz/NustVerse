# `frontend/src/app/(app)/moderator/queue/page.tsx`

## Purpose
Dedicated pending-resources moderation queue sub-route at `/moderator/queue` (`MOD1-7`, `CHK4`, `CHK7`, `PER4`, `SEC7`, `20261125000400`). Displays oldest-first pending resource uploads scoped to the moderator's assigned programmes (`MOD1`, `MOD2`), provides quarantine-safe inspection of file metadata, extracted text previews, duplicate flags, user reports, and per-resource audit history (`CHK7`), and submits `published` / `changes_requested` / `rejected` / `hidden` / `archived` decisions with non-self-approval (`MOD4`) and 72-hour escalation (`MOD7`) enforcement.


## Imports
- `"use client"` directive at top of file.
- `import { Suspense, useCallback, useEffect, useState } from "react"`
- `import Link from "next/link"`
- `import { useRouter, useSearchParams } from "next/navigation"`
- `import { AlertCircle, ArrowLeft, RefreshCw, Shield, ShieldAlert } from "lucide-react"`
- `import { AppShell } from "@/components/layout/AppShell"`
- `import { ModerationQueue } from "@/components/moderation/ModerationQueue"`
- `import { ReviewPanel } from "@/components/moderation/ReviewPanel"`
- `import { api, ApiError } from "@/lib/api/client"`
- `import type { Course, ModerationDecision, ModerationQueueItem, MyProfile, PageMeta, School } from "@/lib/api/types"`

## Exports
```tsx
export default function ModeratorQueuePage(): React.JSX.Element;
```

Internal subcomponents, constants & helpers:
```tsx
function ModeratorQueueContent(): React.JSX.Element;
```
```ts
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const DEFAULT_PAGE_META: PageMeta = { page: 1, per_page: 20, has_more: false };

function isValidUuid(value: unknown): value is string;
function hasModeratorAccess(profile: MyProfile | null): boolean;
```

## Connections to Other Files
- Wrapped in `<AppShell initialProfile={profile}>` (`frontend/src/components/layout/AppShell.tsx`).
- Composes:
  - `<ModerationQueue />` (`frontend/src/components/moderation/ModerationQueue.tsx`)
  - `<ReviewPanel />` (`frontend/src/components/moderation/ReviewPanel.tsx`).
- Route-guarded at edge by `frontend/src/middleware.ts` (`moderator` or `administrator` role required).
- Calls `frontend/src/lib/api/client.ts` (using types from `frontend/src/lib/api/types.ts`):
  - `api.profile.getMe()` -> `services/identity-catalogue/internal/handler/profile.go`
  - `api.catalogue.listSchools()`, `api.catalogue.listCourses(...)` -> `services/identity-catalogue/internal/handler/catalogue.go`
  - `api.moderation.listQueue(params)`, `api.moderation.getDetail(resourceId)`, `api.moderation.reviewResource(resourceId, input)` -> `services/moderation-search/internal/handler/moderation.go`.
- Links to:
  - `/moderator` (`frontend/src/app/moderator/page.tsx` ; unified moderation & catalogue requests hub)
  - `/admin?tab=moderation` (`frontend/src/app/admin/page.tsx` ; escalated `>72h` items for administrators)
  - `/dashboard` (`frontend/src/app/dashboard/page.tsx`).

## Endpoints / Logic Owned
- **Role & Profile Verification (`MOD1`)**:
  - Loads `api.profile.getMe()` on mount.
  - Checks `hasModeratorAccess(profile)` (`roles.includes("moderator") || roles.includes("administrator")`). Non-moderators see a `"Moderator access required"` `403` panel with `<Link href="/dashboard">` without firing `api.moderation.listQueue`.
  - Displays assigned `profile.moderator_scopes` chips (`programme_name`, `Batch ${admission_year}`) and link to `/moderator?tab=catalogue` for missing-catalogue requests (`CAT5`).
- **Scoped Oldest-First Queue & Filters (`MOD2`, `PER4`)**:
  - Reads optional `?school_id=`, `?course_id=`, `?page=`, and `?resource=` from `useSearchParams()` inside `<Suspense>`, validating UUIDs via `isValidUuid`.
  - Loads `api.moderation.listQueue({ school_id: schoolId || undefined, course_id: courseId || undefined, page, per_page: 20 }, { signal })` with `AbortController`.
  - Preserves exact server ordering (`pending_since ASC`) inside `<ModerationQueue />`, showing escalation countdowns (`escalation_at`), `duplicate_count`, and `is_own_upload` badges.
- **Quarantine-Safe Inspection & Decision Submission (`CHK7`, `MOD3`, `MOD4`, `MOD7`)**:
  - Clicking `"Review"` in `<ModerationQueue />` sets `selectedResourceId` (and optionally updates `?resource=<id>` via `router.replace`), mounting `<ReviewPanel />` beside or over the queue.
  - `<ReviewPanel />` loads `api.moderation.getDetail(selectedResourceId)` without ever calling `api.resources.createDownloadUrl`.
  - When `onReviewed(resourceId, decision)` fires after `api.moderation.reviewResource`, closes/advances selection, displays a confirmation banner, and reloads `listQueue` so the reviewed resource leaves the pending queue immediately.

## DB Tables & Columns Touched
None directly from the browser; consumes Kong-fronted API endpoints backed by:
- `public.profiles`, `public.user_roles`, `public.moderator_scopes` (`user_id`, `programme_id`, `admission_year`)
- `public.moderation_queue` view (`resource_id`, `course_id`, `pending_since`, `escalation_at`)
- `public.resources` (`id`, `title`, `description`, `status`, `uploader_id`, `offering_id`, `current_revision_id`, `pending_since`, `published_at`)
- `public.resource_revisions`, `public.resource_files` (`id`, `slot`, `original_name`, `byte_size`, `storage_state`, `detected_format`, `sha256`, `antivirus_result`, `check_status`, `extracted_text`, `extracted_pages`, `duplicate_of_file_id`)
- `public.resource_duplicate_flags`, `public.resource_reports`, `public.audit_log`, `public.event_outbox`, `public.resource_search_documents`
- `app_private.can_moderate_course(uuid, uuid)` & `app_private.review_resource(uuid, uuid, text, text)`.

## Error Handling
- `ApiError` `401 unauthorized` -> `router.replace("/login?next=/moderator/queue")`.
- `ApiError` `403 profile_incomplete` -> `router.replace("/onboarding")`; `403 account_suspended` -> `router.replace("/profile?suspended=1")`.
- `ApiError` `403 forbidden` on queue/detail/review -> renders permission/escalation alert and refreshes queue state.
- `ApiError` `409 conflict` / `422 validation_error` during review -> handled inline inside `<ReviewPanel />` (e.g., blank reason for `changes_requested` / `rejected`, or item already reviewed).
- Malformed `?resource=`, `?school_id=`, or `?course_id=` query values fail `isValidUuid` gracefully without sending invalid `400` API queries.
- `AbortError` from filter/page changes is ignored silently.

## Config / Env Vars
- None directly (relies on `NEXT_PUBLIC_API_URL` via `frontend/src/lib/api/client.ts`).

## Test Notes
- Component tests (`src/app/(app)/moderator/queue/page.test.tsx` via Vitest + `@testing-library/react` with mocked `api` and `next/navigation`):
  - Non-moderator user sees `"Moderator access required"` and never calls `api.moderation.listQueue`.
  - Moderator sees oldest-first `<ModerationQueue />` rows, selects a row to open `<ReviewPanel />`, and inspects file metadata / `extracted_preview` without any `api.resources.createDownloadUrl` invocation (`CHK7`).
  - Submitting a review via `<ReviewPanel />` calls `api.moderation.reviewResource` and refreshes `api.moderation.listQueue`.
  - Changing `school_id` resets `course_id` and `page = 1`, and malformed `?resource=bad` does not invoke `api.moderation.getDetail`.
