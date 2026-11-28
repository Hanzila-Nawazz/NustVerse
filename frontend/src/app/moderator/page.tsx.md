# `frontend/src/app/moderator/page.tsx`

## Purpose
Scoped moderation workspace and two-stage catalogue request review console at `/moderator` (`MOD1-7`, `CHK7`, `CAT5`, `UPL6`, `PER4`, `20261125000400`, `20261125001100`). Allows assigned moderators and administrators to inspect pending resource uploads (oldest-first), review safe check metadata, extracted text previews, duplicate flags, and reports without ever serving quarantine files, issue approve/request-changes/reject/hide/archive decisions with self-approval and 72-hour escalation enforcement, and triage student missing-catalogue requests.

**Architectural & Contradiction Reconciliation**:
- **Exact `ReviewCatalogueRequestInput` contract (`types.ts.md`, `catalogue_service.go.md`, `20261125001100`)**: Sends `reason: trimmedNote` as a `string` (never `undefined`) on `api.catalogue.reviewRequest`, requiring non-empty trimmed `reason` (`1..1000` chars) for `"rejected"` and a valid `resolved_id` UUID when an administrator selects `"approved"`.
- **Complete catalogue request kinds & account-gate parity (`20261125001100`, `AppShell.tsx.md`)**: Supports all four `CatalogueRequestKind` values (`"course" | "instructor" | "term" | "resource_type"`) and handles `403 email_not_verified` alongside `401`, `403 profile_incomplete`, and `403 account_suspended`.

## Imports
- `"use client"` directive at top of file.
- `import { Suspense, useCallback, useEffect, useMemo, useState } from "react"`
- `import Link from "next/link"`
- `import { useRouter, useSearchParams } from "next/navigation"`
- `import { AlertCircle, AlertTriangle, CheckCircle2, ChevronLeft, ChevronRight, Clock, ExternalLink, FileText, FolderPlus, History, Loader2, RefreshCw, Shield, ShieldAlert, XCircle } from "lucide-react"`
- `import { AppShell } from "@/components/layout/AppShell"`
- `import { api, ApiError } from "@/lib/api/client"`
- `import type { CatalogueRequest, CatalogueRequestKind, CatalogueRequestStatus, CatalogueReviewDecision, Course, ModerationDecision, ModerationQueueItem, ModerationResourceDetail, MyProfile, School } from "@/lib/api/types"`

## Exports
```tsx
export default function ModeratorPage(): React.JSX.Element;
```

Internal subcomponents, types, constants & helpers:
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
- Wrapped in `<AppShell initialProfile={profile}>` (`frontend/src/components/layout/AppShell.tsx`).
- Calls `frontend/src/lib/api/client.ts`:
  - `api.profile.getMe()` (`services/identity-catalogue/internal/handler/profile.go`)
  - `api.moderation.listQueue(params)`, `api.moderation.getDetail(resourceId)`, `api.moderation.reviewResource(resourceId, input)` (`services/moderation-search/internal/handler/moderation.go`)
  - `api.catalogue.listSchools()`, `api.catalogue.listCourses(params)`, `api.catalogue.listRequestQueue(params)`, `api.catalogue.reviewRequest(requestId, input)` (`services/identity-catalogue/internal/handler/catalogue.go`)
- Consumes `ModerationQueueItem`, `ModerationResourceDetail`, `ModerationDecision`, `CatalogueRequest`, `CatalogueRequestKind`, `CatalogueRequestStatus`, `CatalogueReviewDecision`, `ReviewCatalogueRequestInput`, `Course`, `School`, and `MyProfile` from `frontend/src/lib/api/types.ts`.
- Navigated to from:
  - `frontend/src/components/layout/AppShell.tsx` (`"Moderation"` nav link, visible to `"moderator"` and `"administrator"` roles)
  - `frontend/src/app/notifications/page.tsx` (`"moderator_queue_item"` -> `/moderator`)
  - `services/worker-notification/internal/mailer/smtp.go` daily moderator digest email (`/moderator`).
- Links to `/users/[id]` (`frontend/src/app/users/[id]/page.tsx`), `/resources/[id]` (`frontend/src/app/resources/[id]/page.tsx` for published duplicate candidates), `/admin` (`frontend/src/app/admin/page.tsx` for escalated items or creating new catalogue entries), and `/dashboard`.

## Endpoints / Logic Owned
- **API Endpoints Consumed**:
  | Method | Path | Purpose | Success Status & Response Shape |
  |---|---|---|---|
  | `GET` | `/api/v1/me/profile` | Verify caller roles & load `moderator_scopes` | `200 OK` -> `MyProfile` |
  | `GET` | `/api/v1/moderation/queue?school_id=&course_id=&page=&per_page=20` | Load oldest-first scoped pending queue | `200 OK` -> `ListResponse<ModerationQueueItem>` |
  | `GET` | `/api/v1/moderation/resources/{id}` | Inspect quarantine-safe files, text preview, flags, reports & audit | `200 OK` -> `ModerationResourceDetail` |
  | `POST` | `/api/v1/moderation/resources/{id}/review` | Submit `{ decision, reason? }` moderation decision | `204 No Content` |
  | `GET` | `/api/v1/catalogue/schools` | Populate school filter dropdown | `200 OK` -> `ItemsResponse<School>` |
  | `GET` | `/api/v1/catalogue/courses?school_id=&page=1&per_page=100` | Populate course filter dropdown | `200 OK` -> `ListResponse<Course>` |
  | `GET` | `/api/v1/catalogue/requests/queue?status=&kind=&page=&per_page=20` | Load scoped missing-catalogue request queue | `200 OK` -> `ListResponse<CatalogueRequest>` |
  | `POST` | `/api/v1/catalogue/requests/{id}/review` | Escalate (`pending_admin`), approve (`approved`), or decline (`rejected`) | `200 OK` -> `CatalogueRequest` |
- **Role Verification & Scope Display (`MOD1`)**:
  - Fetches `api.profile.getMe()` on mount.
  - Verifies `profile.roles` contains `"moderator"` or `"administrator"`. Non-moderators render a clean `"Moderator access required"` `403` panel with a `"Back to Dashboard"` link without calling queue endpoints.
  - Displays assigned `profile.moderator_scopes` badges (`programme_name`, `Batch ${admission_year}`) with a note that queue scope is determined by programme courses (`MOD1`).
  - Wraps `ModeratorPageContent` in `<Suspense>` so `useSearchParams()` reads `?tab=resources|catalogue` and optional `?resource=<uuid>` safely in Next.js 15.
- **Pending Resource Moderation Queue (`MOD2`, `MOD7`, `PER4`)**:
  - Loads `api.moderation.listQueue({ school_id: schoolFilter || undefined, course_id: courseFilter || undefined, page, per_page: 20 })` ordered oldest-first (`pending_since ASC`).
  - Provides `school_id` and `course_id` filter selectors hydrated from `api.catalogue.listSchools()` and `api.catalogue.listCourses({ school_id, page: 1, per_page: 100 })` plus pagination (`20`/page).
  - Displays duplicate count badges, `is_own_upload` badges, and `formatEscalationCountdown(item.escalation_at)` (`<12h` highlighted urgent; `is_escalated` flagged for admin attention).
- **Safe Resource Inspection & Review (`CHK7`, `MOD3`, `MOD4`, `MOD5`)**:
  - Selecting a queue row (or passing valid `?resource=<uuid>`) calls `api.moderation.getDetail(resourceId)` and renders a split inspection panel:
    - Submission metadata, tags, offering (`course_code`, `term_season`/`term_year`, `instructor_name`), and uploader link (`/users/${detail.uploader_id}`).
    - **Quarantine-Safe File Inspection (`CHK7`)**: Never renders or fetches signed download/quarantine URLs. Displays `original_name`, `formatBytes(byte_size)`, `detected_format`, `antivirus_result`, `check_status`, `storage_state`, `sha256`, `duplicate_of_file_id`, `extracted_pages`, and expandable `extracted_preview` (first 2,000 characters). For `content_kind === "link"`, validates `http:` / `https:` via `safeExternalHref` before rendering an external link.
    - **Duplicate Flags, Reports & Audit History**: Lists `duplicate_flags` (`similarity` percentage and candidate status/link), `reports`, and `audit_history`.
  - Review action bar:
    - For `"pending_review"`: `"Approve & Publish"` (`"published"`), `"Request Changes"` (`"changes_requested"`), `"Reject"` (`"rejected"`).
    - Disables `"Approve & Publish"` whenever `detail.is_own_upload === true` (`MOD4`: no self-approval).
    - Disables review buttons when `detail.is_escalated && !isAdmin` (`MOD7`), pointing to `/admin`.
    - For `"published"`: `"Hide Resource"` (`"hidden"`), `"Archive Resource"` (`"archived"`).
    - For `"hidden"` (admin only): `"Restore & Publish"` (`"published"`), `"Archive Resource"` (`"archived"`).
    - Requires a trimmed non-empty `reason` (`1..500` chars) for `"changes_requested"` and `"rejected"` (`MOD3`) before calling `api.moderation.reviewResource(detail.resource_id, { decision, reason })`.
- **Two-Stage Catalogue Request Triage (`CAT5`, `UPL6`, `20261125001100`)**:
  - Loads `api.catalogue.listRequestQueue({ status: reqStatusFilter, kind: reqKindFilter, page: reqPage, per_page: 20 })` (non-admin moderators default to `"pending_moderator"` within their `moderator_scopes.programme_id`; filterable by `"course" | "instructor" | "term" | "resource_type"`).
  - Non-admin moderators see `pending_moderator` requests in their scopes and can:
    - `"Escalate to Admin"` (`{ decision: "pending_admin", reason: trimmedNote }` where `trimmedNote` may be `""`).
    - `"Decline"` (`{ decision: "rejected", reason: trimmedNote }`, enforcing non-empty trimmed `reason` `1..1000` chars visible to the student requester).
  - Administrators can additionally select `"approved"` with a valid `resolved_id` UUID (`isValidUuid(resolvedId)`, e.g., created in `/admin`) and `reason: trimmedNote`.

## DB Tables & Columns Touched
- None directly from browser; consumes HTTP endpoints backed by:
  - `public.profiles` (`id`, `display_name`, `programme_id`, `admission_year`, `suspended_at`, `suspension_reason`), `public.user_roles` (`user_id`, `role_code`), `public.moderator_scopes` (`user_id`, `programme_id`, `admission_year`), `public.programme_courses` (`programme_id`, `course_id`)
  - `public.moderation_queue` (view: `resource_id`, `course_id`, `pending_since`, `escalation_at`), `public.platform_settings` (`moderation_escalation_hours`)
  - `public.resources` (`id`, `uploader_id`, `offering_id`, `resource_type_id`, `title`, `description`, `status`, `current_revision_id`, `pending_since`, `published_at`, `updated_at`), `public.resource_revisions`, `public.resource_files` (`id`, `revision_id`, `slot`, `original_name`, `byte_size`, `storage_state`, `detected_format`, `sha256`, `antivirus_result`, `check_status`, `extracted_text`, `extracted_pages`, `duplicate_of_file_id`)
  - `public.resource_tags`, `public.tags`, `public.resource_duplicate_flags`, `public.resource_reports`, `public.audit_log`, `public.event_outbox`, `public.resource_search_documents`
  - `public.schools`, `public.courses`, `public.course_offerings`, `public.terms`, `public.instructors`, `public.resource_types`, `public.profile_directory`
  - `public.catalogue_requests` (`id`, `resource_id`, `requester_id`, `programme_id`, `kind`, `proposed_name`, `proposed_code`, `details`, `status`, `resolved_course_id`, `resolved_instructor_id`, `resolved_term_id`, `resolved_resource_type_id`, `reviewed_by`, `reviewed_at`, `review_reason`, `created_at`)
  - SQL helpers: `app_private.can_moderate_course(uuid, uuid)`, `app_private.review_resource(uuid, uuid, text, text)`, `app_private.review_catalogue_request(uuid, uuid, text, text, uuid)`.

## Error Handling
- `ApiError` account gates:
  - `401 unauthorized` -> `router.replace("/login?next=/moderator")`
  - `403 email_not_verified` -> `router.replace("/login?verify=1")`
  - `403 profile_incomplete` -> `router.replace("/onboarding")`
  - `403 account_suspended` -> `router.replace("/profile?suspended=1")`
- `ApiError` `403 forbidden` on detail/review (e.g., item escalated past 72h, outside scope, or self-approval) or `422 validation_error` (missing reason or missing `resolved_id` on approval) surfaces an inline error banner and refreshes the queue so stale items disappear.
- Never issues quarantine download calls (`CHK7`); malformed `?resource=<bad>` query param is ignored cleanly with an inline notice.

## Config / Env Vars
- None directly (relies on `NEXT_PUBLIC_API_URL` via `frontend/src/lib/api/client.ts`).

## Test Notes
- Component tests (`src/app/moderator/page.test.tsx` via Vitest + `@testing-library/react` with mocked `api` and `next/navigation`):
  - Non-moderator student renders `"Moderator access required"` without invoking `api.moderation.listQueue`.
  - Moderator renders oldest-first queue rows, selects a row to inspect `extracted_preview` and `duplicate_flags` without issuing any `createDownloadUrl` calls (`CHK7`).
  - Disables `"Approve & Publish"` when `detail.is_own_upload === true` (`MOD4`).
  - Blocks `"Request Changes"` and `"Reject"` submission when `reason` is empty (`MOD3`), and sends `{ decision: "changes_requested", reason }` when provided.
  - Catalogue Requests tab submits `{ decision: "pending_admin", reason }` for escalation, requires `reason` for `"rejected"`, and requires valid `resolved_id` UUID for admin `"approved"`.
