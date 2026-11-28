# `frontend/src/app/(app)/moderator/page.tsx`

## Purpose
Scoped moderation workspace and two-stage catalogue request review console served at `/moderator` (`MOD1-7`, `CHK7`, `CAT5`, `UPL6`, `PER4`, `20261125000400`, `20261125001100`). Allows assigned moderators and administrators to inspect pending resource uploads (oldest-first), review safe check metadata, extracted text previews, duplicate flags, and user reports without ever serving quarantine files, issue `published` / `changes_requested` / `rejected` / `hidden` / `archived` decisions with non-self-approval and 72-hour escalation enforcement, and triage student missing-catalogue requests.

**Architectural & Contradiction Reconciliation**:
- **Route-group collision & canonical path**: In Next.js App Router, `(app)` is a route group omitted from URLs, so `frontend/src/app/(app)/moderator/page.tsx` and `frontend/src/app/moderator/page.tsx` both resolve to `/moderator` and **cannot coexist** in the same build. Per `blueprint/CHECKLIST.md`, `frontend/src/components/layout/AppShell.tsx`, `frontend/src/middleware.ts`, `services/worker-notification/internal/mailer/smtp.go`, and `frontend/src/app/moderator/page.tsx.md`, **`frontend/src/app/moderator/page.tsx`** is the canonical file path (or if `(app)` route-group folders are adopted instead, this file is the sole `/moderator` page and `frontend/src/app/moderator/page.tsx` must not exist).
- **Consolidates `/moderator/queue` (`frontend/src/app/(app)/moderator/queue/page.tsx`)**: Supersedes the earlier split between a summary-only `/moderator` page and `/moderator/queue`, combining pending queue, safe inspection split-pane, and catalogue request triage under `?tab=resources|catalogue`. Crucially removes the earlier queue stub's `"File list with download links"`, which violated **`CHK7`** (*never serve quarantine*).
- **Fixes audit-log role contradiction (`ADM4`)**: Removes the earlier stub's quick link to a global `"audit log view"` for moderators. Global `GET /api/v1/admin/audit-logs` (`frontend/src/app/admin/page.tsx`, `services/identity-catalogue/internal/handler/admin.go`) is Administrator-only; moderators view per-resource `audit_history` inside `ModerationResourceDetail`, while escalated (`>72h`) items link to `/admin` for administrators.
- **Fixes API & status mismatches**: Replaces `frontend/src/lib/api/moderation.ts` + `frontend/src/lib/types/api.ts` (`QueueItem`, `PaginatedResponse`, `"approve" | "request_changes" | "reject"`, `"declined"`) with canonical `frontend/src/lib/api/client.ts` + `frontend/src/lib/api/types.ts` (`ListResponse<ModerationQueueItem>`, `ModerationDecision`, `CatalogueRequestStatus` `"pending_moderator" | "pending_admin" | "approved" | "rejected"`, matching `20261125000300` / `20261125000400` / `20261125001100`).

## Imports
- `"use client"` directive at top of file.
- `import { Suspense, useCallback, useEffect, useMemo, useState } from "react"`
- `import Link from "next/link"`
- `import { useRouter, useSearchParams } from "next/navigation"`
- `import { AlertCircle, AlertTriangle, CheckCircle2, ChevronLeft, ChevronRight, Clock, ExternalLink, FileText, FolderPlus, History, Loader2, RefreshCw, Shield, ShieldAlert, XCircle } from "lucide-react"`
- `import { AppShell } from "@/components/layout/AppShell"`
- `import { api, ApiError } from "@/lib/api/client"`
- `import type { CatalogueRequest, CatalogueRequestKind, CatalogueRequestStatus, CatalogueReviewDecision, Course, ModerationDecision, ModerationQueueItem, ModerationResourceDetail, MyProfile, School } from "@/lib/api/types"`

## Exported Structs, Interfaces & Functions
```tsx
export default function ModeratorPage(): React.JSX.Element;
```

Internal subcomponents, types & helpers:
```tsx
function ModeratorPageContent(): React.JSX.Element;
```
```ts
type ModeratorTab = "resources" | "catalogue";

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function isValidUuid(value: unknown): value is string;
function formatEscalationCountdown(escalationAt?: string): {
  label: string;
  urgent: boolean;
  escalated: boolean;
};
function formatBytes(bytes: number): string;
function safeExternalHref(raw?: string): string | null;
```

## Connections to Other Files
- Wrapped in `<AppShell initialProfile={profile}>` (`frontend/src/components/layout/AppShell.tsx`) rather than legacy `(app)/layout.tsx` (`Navbar`/`Sidebar`).
- Route-protected server-side at edge by `frontend/src/middleware.ts` (checks Supabase Auth `getUser()`, verified email, complete profile, non-suspended status, and `"moderator"` or `"administrator"` in `profile.roles`).
- Calls `frontend/src/lib/api/client.ts` (consuming types from `frontend/src/lib/api/types.ts`):
  - `api.profile.getMe()` -> `services/identity-catalogue/internal/handler/profile.go`
  - `api.moderation.listQueue(params)`, `api.moderation.getDetail(resourceId)`, `api.moderation.reviewResource(resourceId, input)` -> `services/moderation-search/internal/handler/moderation.go`
  - `api.catalogue.listSchools()`, `api.catalogue.listCourses(params)`, `api.catalogue.listRequestQueue(params)`, `api.catalogue.reviewRequest(requestId, input)` -> `services/identity-catalogue/internal/handler/catalogue.go`
- Reached from `AppShell.tsx` (`"Moderation"` nav link -> `/moderator`) and `notifications/page.tsx` (`"moderator_queue_item"` -> `/moderator`).
- Links to `/users/[id]`, `/resources/[id]` (for published duplicate candidates), `/admin` (for `>72h` escalated items or admin catalogue resolution), and `/dashboard`.

## Endpoints / Logic Owned
- **Role Verification & Scope Display (`MOD1`)**:
  - Fetches `api.profile.getMe()` on mount.
  - Verifies `profile.roles` contains `"moderator"` or `"administrator"`. Non-moderators render a `"Moderator access required"` `403` panel with `<Link href="/dashboard">` without firing queue API calls.
  - Renders `profile.moderator_scopes` chips (`programme_name`, `Batch ${admission_year}`) and notes that queue eligibility follows courses linked to assigned programmes (`MOD1`, `20261125000400`).
  - Wraps `ModeratorPageContent` in `<Suspense>` so `useSearchParams()` reads `?tab=resources|catalogue` and `?resource=<uuid>` safely in Next.js 15.
- **Pending Resource Moderation Queue (`MOD2`, `MOD7`, `PER4`)**:
  - Calls `api.moderation.listQueue({ school_id: schoolFilter || undefined, course_id: courseFilter || undefined, page, per_page: 20 })`, ordered oldest-first (`pending_since ASC`).
  - Populates `school_id` and `course_id` filter dropdowns from `api.catalogue.listSchools()` and `api.catalogue.listCourses({ school_id, page: 1, per_page: 100 })` with `20`/page pagination controls.
  - Displays `duplicate_count` warning badges, `is_own_upload` badges, and `formatEscalationCountdown(item.escalation_at)` (`< 12h` highlighted urgent; `is_escalated` flagged for admin handling).
- **Quarantine-Safe Inspection & Decision Form (`CHK7`, `MOD3`, `MOD4`, `MOD5`, `MOD7`)**:
  - Selecting a queue row (or valid `?resource=<uuid>`) calls `api.moderation.getDetail(resourceId)` and renders:
    - Submission metadata (`title`, `description`, `tags`, `course_code`, `term_season`/`term_year`, `instructor_name`, `resource_type_name`, uploader link `/users/${detail.uploader_id}`).
    - **Quarantine-Safe File Inspection (`CHK7`)**: Never requests or renders `createDownloadUrl` or storage links for quarantine files. Displays `original_name`, `formatBytes(byte_size)`, `detected_format`, `antivirus_result`, `check_status`, `storage_state`, `sha256`, `duplicate_of_file_id`, `extracted_pages`, and expandable `extracted_preview` (first 2,000 chars). For `content_kind === "link"`, validates `http:` / `https:` via `safeExternalHref` before rendering an external link (`rel="noopener noreferrer"`).
    - **Duplicate Flags, Reports & Per-Resource Audit History**: Displays `duplicate_flags` (`similarity` %, candidate title/status/link), `reports`, and `audit_history` (entries from `public.audit_log` for this resource).
  - Decision controls:
    - `"pending_review"`: `"Approve & Publish"` (`"published"`), `"Request Changes"` (`"changes_requested"`), `"Reject"` (`"rejected"`).
    - Disables `"Approve & Publish"` whenever `detail.is_own_upload === true` (`MOD4` no self-approval).
    - Disables review buttons when `detail.is_escalated && !isAdmin` (`MOD7` >72h escalation), pointing to `/admin`.
    - `"published"`: `"Hide Resource"` (`"hidden"`), `"Archive Resource"` (`"archived"`).
    - `"hidden"` (admin only): `"Restore & Publish"` (`"published"`), `"Archive Resource"` (`"archived"`).
    - Enforces trimmed non-empty `reason` (`1..500` chars) for `"changes_requested"` and `"rejected"` (`MOD3`) before calling `api.moderation.reviewResource(detail.resource_id, { decision, reason })`, then refreshes queue and clears/reloads selection.
- **Two-Stage Catalogue Request Triage (`CAT5`, `UPL6`, `20261125001100`)**:
  - Calls `api.catalogue.listRequestQueue({ status: reqStatusFilter, kind: reqKindFilter, page: reqPage, per_page: 20 })`.
  - Displays `kind` (`course | instructor | term | resource_type`), `proposed_name`, `proposed_code`, `details`, `programme_name`, `requester_name`, `resource_id` link, `status`, and `review_reason`.
  - Moderators triage `pending_moderator` items in their assigned `moderator_scopes`:
    - `"Escalate to Admin"` -> `{ decision: "pending_admin", reason }` (optional note or trimmed reason).
    - `"Decline"` -> `{ decision: "rejected", reason }` (requires non-empty trimmed `reason`, visible to the student requester on their draft).
  - Administrators triage `pending_admin` items -> `"Approve & Resolve"` (`{ decision: "approved", resolved_id, reason }`, validating `isValidUuid(resolved_id)`) or `"Decline"` (`{ decision: "rejected", reason }`).

## Data / DB Tables & Functions Touched
- None directly from browser; consumes Kong-fronted API routes backed by:
  - `GET /api/v1/me/profile` -> `public.profiles`, `public.user_roles`, `public.moderator_scopes` (`user_id`, `programme_id`, `admission_year`), `public.programmes`.
  - `GET /api/v1/moderation/queue` -> `public.moderation_queue` (`resource_id`, `course_id`, `pending_since`, `escalation_at`), `public.resources`, `public.programme_courses`, `public.moderator_scopes`, `app_private.can_moderate_course`.
  - `GET /api/v1/moderation/resources/{id}` -> `public.resources`, `public.resource_revisions`, `public.resource_files` (`id`, `slot`, `original_name`, `byte_size`, `storage_state`, `detected_format`, `sha256`, `antivirus_result`, `check_status`, `extracted_text`, `extracted_pages`, `duplicate_of_file_id`), `public.resource_duplicate_flags`, `public.resource_reports`, `public.audit_log` (`id`, `actor_id`, `entity_type`, `entity_id`, `action`, `reason`, `details`, `created_at`).
  - `POST /api/v1/moderation/resources/{id}/review` -> `app_private.review_resource`, `public.resources`, `public.audit_log`, `public.event_outbox`, `public.resource_search_documents`.
  - `GET /api/v1/catalogue/requests/queue` & `POST /api/v1/catalogue/requests/{id}/review` -> `public.catalogue_requests` (`id`, `resource_id`, `requester_id`, `programme_id`, `kind`, `proposed_name`, `proposed_code`, `details`, `status`, `resolved_course_id`, `resolved_instructor_id`, `resolved_term_id`, `resolved_resource_type_id`, `reviewed_by`, `reviewed_at`, `review_reason`), `app_private.review_catalogue_request`, `public.audit_log`.

## Error Handling
- `ApiError` `401 unauthorized` -> `router.replace("/login?next=/moderator")`.
- `ApiError` `403 profile_incomplete` -> `router.replace("/onboarding")`; `403 account_suspended` -> `router.replace("/profile?suspended=1")`.
- `ApiError` `403 forbidden` on detail/review (e.g. item escalated past 72h, outside moderator scope, or self-approval) or `409 conflict` (already reviewed) or `422 validation_error` surfaces an inline alert banner and refreshes queue state so stale rows disappear.
- Malformed `?resource=<bad>` query values fail `isValidUuid` cleanly with a non-fatal inline notice without firing a malformed `GET` call.

## Config / Env
- Consumes no environment variables directly (relies on `NEXT_PUBLIC_API_URL` via `frontend/src/lib/api/client.ts`).

## Test Notes
- Component tests (`src/app/moderator/page.test.tsx` via Vitest + `@testing-library/react` with mocked `api` and `next/navigation`):
  - Non-moderator student sees `"Moderator access required"` and never invokes `api.moderation.listQueue`.
  - Moderator sees oldest-first queue rows, selects an item to inspect `extracted_preview` and `duplicate_flags` without calling `api.resources.createDownloadUrl` (`CHK7`).
  - `"Approve & Publish"` is disabled when `detail.is_own_upload === true` (`MOD4`), and review actions are disabled when `detail.is_escalated && !isAdmin` (`MOD7`).
  - Submitting `"Request Changes"` or `"Reject"` with blank `reason` shows inline validation error without calling `api.moderation.reviewResource` (`MOD3`).
  - Catalogue Requests tab submits `{ decision: "pending_admin", reason }` on escalation and enforces non-empty `reason` on `"rejected"`.
