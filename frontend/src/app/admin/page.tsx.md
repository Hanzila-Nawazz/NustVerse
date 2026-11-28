# `frontend/src/app/admin/page.tsx`

## Purpose
Administrator governance, academic catalogue management, user/role/scope administration, escalated and hidden resource handling, support request triage, immutable audit-log inspection, and platform analytics console at `/admin` (`ADM1-5`, `AUTH1`, `CAT1-6`, `MOD1`, `MOD6`, `MOD7`, `PROF5`, `SRCH9`, `MNT3`). Enforces administrator-only access inside `<AppShell />`, collects and validates an audit reason on every mutating administrative action (`ADM4`), and coordinates all privileged endpoints across `identity-catalogue` and `moderation-search`.

**Architectural & Contradiction Reconciliation**:
- **Canonical role & account-gate order (`AppShell.tsx`, `client.ts`)**: Evaluates `profile.email_verified`, `profile.is_suspended`, `profile.is_profile_complete`, and `profile.roles.includes("administrator")` in strict precedence so unverified, suspended, or pre-onboarding accounts redirect cleanly before displaying the `403` `"Administrator access required"` panel to non-admin active users.
- **Two-stage catalogue request boundary (`20261125001100`, `catalogue_repo.go`)**: `app_private.review_catalogue_request` enforces that administrators resolve `"pending_admin"` requests (`decision: "approved" | "rejected"`, requiring `resolved_id` matching `kind` on `"approved"` and non-empty `reason` on `"rejected"`), whereas `"pending_moderator"` items can only be forwarded/declined by a scoped moderator.
- **Canonical `"support_requests"` schema (`20261125000900`, `20261125001200`)**: Uses `api.admin.listSupportRequests` and `api.admin.reviewSupportRequest(id, { approve, reason })` across `"batch_correction"`, `"account_issue"`, `"feedback"`, and `"other"` categories (`review_reason` preserved separately from requester `reason`).

## Imports
- `"use client"` directive at top of file.
- `import { Suspense, useCallback, useEffect, useState, type FormEvent } from "react"`
- `import Link from "next/link"`
- `import { useRouter, useSearchParams } from "next/navigation"`
- `import { Activity, AlertCircle, AlertTriangle, BarChart3, CheckCircle2, ChevronLeft, ChevronRight, Database, FileWarning, History, LifeBuoy, Loader2, RefreshCw, Search, ShieldAlert, ShieldCheck, Trash2, UserCheck, UserX } from "lucide-react"`
- `import { AppShell } from "@/components/layout/AppShell"`
- `import { api, ApiError } from "@/lib/api/client"`
- `import type { AdminStats, AdminUserSummary, AllowedEmailDomain, AuditLogEntry, Campus, CatalogueRequest, CatalogueRequestKind, CatalogueRequestStatus, Course, CourseDetail, CourseOffering, HiddenResourceSummary, Instructor, ModerationDecision, ModerationQueueItem, ModerationResourceDetail, ModeratorScopeInput, MyProfile, NoResultQuerySummary, Programme, ResourceType, RoleCode, School, SupportRequestAdminView, SupportRequestCategory, SupportRequestStatus, Tag, Term, TermSeason } from "@/lib/api/types"`

## Exports
```tsx
export default function AdminPage(): React.JSX.Element;
```

Internal subcomponents, constants & helpers:
```tsx
function AdminPageContent(): React.JSX.Element;
```
```ts
type AdminTab =
  | "overview"
  | "moderation"
  | "catalogue"
  | "users"
  | "support"
  | "audit";

type CatalogueSection =
  | "structure"
  | "courses"
  | "instructors"
  | "terms_offerings"
  | "types_tags_domains"
  | "requests";

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function isValidUuid(value: unknown): value is string;
function validateRequiredReason(reason: string): string | null;
function parseAdminTab(raw: string | null): AdminTab;
```

## Connections to Other Files
- Wrapped in `<AppShell initialProfile={profile}>` (`frontend/src/components/layout/AppShell.tsx`).
- Calls `frontend/src/lib/api/client.ts`:
  - `api.profile.getMe()` (`services/identity-catalogue/internal/handler/profile.go`)
  - `api.admin.*` routed to `services/identity-catalogue/internal/handler/admin.go` (campuses, schools, programmes, courses, aliases, instructors, terms, offerings, `mergeOfferings`, resource types, allowed domains, tags, users, roles, moderator scopes, suspend/unsuspend, support requests, audit logs, stats)
  - `api.admin.listEscalatedQueue`, `api.admin.listHiddenResources`, `api.admin.permanentlyDeleteResource`, and `api.admin.listNoResultQueries` routed to `services/moderation-search/internal/handler/{moderation,search}.go`
  - `api.catalogue.*` (`listCampuses(true)`, `listSchools({ include_inactive: true })`, `listProgrammes({ include_inactive: true })`, `listCourses({ include_inactive: true, ... })`, `getCourse`, `listInstructors({ include_inactive: true, ... })`, `listTerms`, `listResourceTypes(true)`, `listOfferings`, `listTags(true)`, `listRequestQueue`, `reviewRequest`) routed to `services/identity-catalogue/internal/handler/catalogue.go`
  - `api.moderation.getDetail(resourceId)` and `api.moderation.reviewResource(resourceId, input)` (`services/moderation-search/internal/handler/moderation.go`).
- Consumes request/response DTOs from `frontend/src/lib/api/types.ts`.
- Links to `/moderator` (`frontend/src/app/moderator/page.tsx`), `/users/[id]` (`frontend/src/app/users/[id]/page.tsx`), `/resources/[id]` (`frontend/src/app/resources/[id]/page.tsx`), and `/dashboard` (`frontend/src/app/dashboard/page.tsx`).

## Endpoints / Logic Owned

### API Endpoints Consumed
| Method | Path | Purpose | Success Status & Response Shape |
|---|---|---|---|
| `GET` | `/api/v1/me/profile` | Verify caller session and `"administrator"` role | `200 OK` -> `MyProfile` |
| `GET` | `/api/v1/admin/stats` | Overview KPI counts + top 20 zero-result queries | `200 OK` -> `AdminStats` |
| `GET` | `/api/v1/admin/no-result-queries?page={p}&per_page=20` | Paginated zero-result search query analytics | `200 OK` -> `ListResponse<NoResultQuerySummary>` |
| `GET` | `/api/v1/admin/moderation/escalated?page={p}&per_page=20` | Pending resources `> 72h` past escalation | `200 OK` -> `ListResponse<ModerationQueueItem>` |
| `GET` | `/api/v1/admin/resources/hidden?page={p}&per_page=20` | Auto-hidden or moderator-hidden resources | `200 OK` -> `ListResponse<HiddenResourceSummary>` |
| `GET` | `/api/v1/moderation/resources/{id}` | Quarantine-safe inspection detail (`files`, `reports`, `audit_history`) | `200 OK` -> `ModerationResourceDetail` |
| `POST` | `/api/v1/moderation/resources/{id}/review` | Publish/changes/reject escalated or restore/archive hidden item | `204 No Content` |
| `DELETE` | `/api/v1/admin/resources/{id}` | Permanently remove resource + purge storage + write audit | `204 No Content` |
| `POST` / `PATCH` | `/api/v1/admin/{campuses,schools,programmes,courses,instructors,resource-types,domains,tags}` | Create or update/deactivate catalogue entities (`reason` required) | `201 Created` / `200 OK` -> entity DTO |
| `POST` / `DELETE` | `/api/v1/admin/courses/{id}/programmes` & `/aliases`, `/instructors/{id}/schools` | Link/unlink shared courses, aliases, and instructor schools | `201 Created` / `204 No Content` |
| `POST` | `/api/v1/admin/terms`, `/offerings`, `/offerings/merge` | Create term/offering or merge unknown offering (`reassigned_resources`) | `201 Created` / `200 OK` |
| `GET` | `/api/v1/admin/domains` | List active and inactive allowed email domains | `200 OK` -> `ItemsResponse<AllowedEmailDomain>` |
| `GET` | `/api/v1/catalogue/requests/queue` & `POST .../review` | Inspect and resolve `pending_admin` catalogue requests | `200 OK` -> `ListResponse<CatalogueRequest>` / `CatalogueRequest` |
| `GET` | `/api/v1/admin/users` | Search/filter user directory (`q`, `role`, `is_suspended`, `programme_id`) | `200 OK` -> `ListResponse<AdminUserSummary>` |
| `POST` / `DELETE` | `/api/v1/admin/users/{id}/roles` (`/{role}`) & `PUT .../moderator-scopes` | Grant/revoke `moderator`/`administrator` and set programme/batch scopes | `204 No Content` |
| `POST` | `/api/v1/admin/users/{id}/suspend` & `/unsuspend` | Suspend or unsuspend user account (`reason` required) | `204 No Content` |
| `GET` / `POST` | `/api/v1/admin/support-requests` & `/{id}/review` | Triage and approve/decline support & batch correction requests | `200 OK` / `204 No Content` |
| `GET` | `/api/v1/admin/audit-logs` | Inspect append-only audit trail (`actor_id`, `entity_type`, `entity_id`, `action`) | `200 OK` -> `ListResponse<AuditLogEntry>` |

### UI & State Logic
- **Administrator Role Guard & Tab Routing (`ADM1-5`)**:
  - Wraps `AdminPageContent` in `<Suspense>` so `useSearchParams()` reads `?tab=overview|moderation|catalogue|users|support|audit` safely (`parseAdminTab` defaults invalid/absent values to `"overview"`).
  - Fetches `api.profile.getMe()` on mount:
    - If `!profile.email_verified` -> `router.replace("/login?verify=1")`.
    - Else if `profile.is_suspended` -> `router.replace("/profile?suspended=1")`.
    - Else if `!profile.is_profile_complete` -> `router.replace("/onboarding")`.
    - Else if `!profile.roles.includes("administrator")` -> renders `"Administrator access required"` (`403`) card with link to `/dashboard` without firing privileged admin requests.
- **Overview & No-Result Search Analytics Tab (`ADM5`, `SRCH9`)**:
  - Loads `api.admin.getStats()` and paginated `api.admin.listNoResultQueries({ page, per_page: 20 })`.
  - Renders KPI cards (`total_users`, `verified_active_users`, `suspended_users`, `published_resources`, `pending_review_resources`, `hidden_resources`, `check_failed_resources`, `pending_support_requests`, `pending_catalogue_moderator`, `pending_catalogue_admin`) linking directly to the matching tab.
  - Renders `top_no_result_searches` and paginated zero-result queries (`query`, `hit_count`, `last_seen`).
- **Escalated & Hidden Resources Tab (`ADM3`, `MOD5`, `MOD6`, `MOD7`)**:
  - Loads `api.admin.listEscalatedQueue({ page, per_page: 20 })` (`> 72h` pending items) and `api.admin.listHiddenResources({ page, per_page: 20 })` (`report_count`, `last_hide_reason`, `hidden_at`).
  - Clicking an item opens `api.moderation.getDetail(resourceId)` (quarantine-safe inspection; never downloads quarantine objects) and enables:
    - Escalated `pending_review` items: `api.moderation.reviewResource(id, { decision: "published" | "changes_requested" | "rejected", reason })` (respects `is_own_upload` self-approval guard from `MOD4` and `app_private.review_resource`, and requires non-empty `reason` for `changes_requested` / `rejected`).
    - `hidden` items: restore (`"published"`), archive (`"archived"`), or permanently remove via `api.admin.permanentlyDeleteResource(id, reason)` after explicit confirmation dialog and required `1..500`-char `reason` (`ADM3`).
- **Catalogue, Offerings Merge, Email Domains & Two-Stage Requests Tab (`ADM1`, `AUTH1`, `CAT1-6`, `MNT3`)**:
  - Every create/update/link/unlink/merge action validates `validateRequiredReason(reason)` (`1..500` trimmed chars) before dispatching so `public.audit_log` always records actor, target, action, timestamp, and reason (`ADM4`).
  - Sub-sections (`CatalogueSection`):
    1. `structure`: CRUD + `is_active` toggle for campuses (`createCampus`/`updateCampus`), schools (`createSchool`/`updateSchool`), and programmes (`createProgramme`/`updateProgramme`).
    2. `courses`: paginated `listCourses({ include_inactive: true, ... })`, `createCourse`/`updateCourse`, course detail drawer (`getCourse`) managing `linkCourseProgramme`/`unlinkCourseProgramme` and `addCourseAlias`/`deleteCourseAlias`.
    3. `instructors`: paginated `listInstructors({ include_inactive: true, ... })`, `createInstructor` (with `school_ids`), `updateInstructor`, `linkInstructorSchool`/`unlinkInstructorSchool`.
    4. `terms_offerings`: `createTerm` (`Spring|Summer|Fall|Winter`, `year`), `listOfferings`, `createOffering` (supports `null`/omitted `term_id` and `instructor_id` for `"Not sure"` offerings per `CAT3`), and `mergeOfferings` (`source_offering_id` -> `target_offering_id`, displaying `reassigned_resources` count).
    5. `types_tags_domains`: CRUD + activation toggles for `resource_types`, `tags`, and `allowed_email_domains` (`createAllowedDomain`, `updateAllowedDomain` with optional `school_id` or `clear_school: true`).
    6. `requests`: defaults filter to `"pending_admin"` via `api.catalogue.listRequestQueue({ status, page, per_page: 20 })`. For `"pending_admin"` requests, renders `"Approve"` (`decision: "approved"`, requiring valid `resolved_id` UUID for a matching `course`/`instructor`/`term`/`resource_type` plus `reason`) and `"Reject"` (`decision: "rejected"`, requiring `reason`). For `"pending_moderator"` items, allows forwarding (`"pending_admin"`) or rejecting only when caller also holds `"moderator"` scope for `request.programme_id` (matching `app_private.review_catalogue_request`).
- **Users, Roles, Moderator Scopes & Suspensions Tab (`ADM2`, `MOD1`)**:
  - Paginated `api.admin.listUsers({ q, role, is_suspended, programme_id, page, per_page: 20 })`.
  - Per-user management panel (all requiring `1..500`-char `reason`):
    - Grant/revoke `"moderator"` or `"administrator"` roles (`grantUserRole`, `revokeUserRole`; `"student"` base role is immutable and self-revoke of `"administrator"` when `user.id === profile.id` is blocked).
    - Edit `moderator_scopes` (`replaceModeratorScopes` with `{ programme_id, admission_year }[]`, enabled when user has `"moderator"` role).
    - Suspend/unsuspend (`suspendUser`, `unsuspendUser`; self-suspension when `user.id === profile.id` is blocked).
- **Support Requests Tab (`PROF5`, `20261125000900`, `20261125001200`)**:
  - Paginated `api.admin.listSupportRequests({ status, category, page, per_page: 20 })`.
  - Displays `requester_name`, `requester_email`, `category`, `requested_year`, `reason` (student text), `status`, and `review_reason` (admin decision reason).
  - For `"pending"` requests, renders `"Approve"` (`approve: true`) and `"Decline"` (`approve: false`) with required `reason` calling `api.admin.reviewSupportRequest(id, { approve, reason })` (note: approving `"batch_correction"` updates `profiles.admission_year` in SQL without consuming `batch_self_changes`).
- **Immutable Audit Log Tab (`ADM4`, `MOD6`)**:
  - Paginated `api.admin.listAuditLogs({ actor_id, entity_type, entity_id, action, page, per_page: 20 })` displaying `created_at`, `actor_name`/`actor_id`, `entity_type`, `entity_id`, `action`, `reason`, and expandable `details` JSON.

## Data / DB Tables & Columns Touched
None directly from browser; consumes HTTP endpoints backed by:
- `public.campuses` (`id`, `code`, `name`, `city`, `location`, `is_active`, `created_at`)
- `public.schools` (`id`, `campus_id`, `name`, `abbreviation`, `is_active`, `created_at`)
- `public.programmes` (`id`, `school_id`, `name`, `duration_years`, `is_active`, `created_at`)
- `public.courses` (`id`, `school_id`, `code`, `normalized_code`, `title`, `is_active`, `created_at`)
- `public.programme_courses` (`programme_id`, `course_id`), `public.course_aliases` (`id`, `course_id`, `alias`)
- `public.instructors` (`id`, `name`, `description`, `is_active`), `public.instructor_schools` (`instructor_id`, `school_id`)
- `public.terms` (`id`, `season`, `year`), `public.course_offerings` (`id`, `course_id`, `term_id`, `instructor_id`)
- `public.resource_types` (`id`, `name`, `description`, `is_active`), `public.tags` (`id`, `name`, `is_active`), `public.allowed_email_domains` (`id`, `domain`, `school_id`, `is_active`)
- `public.catalogue_requests` (`id`, `resource_id`, `requester_id`, `programme_id`, `kind`, `proposed_name`, `proposed_code`, `details`, `status`, `resolved_course_id`, `resolved_instructor_id`, `resolved_term_id`, `resolved_resource_type_id`, `reviewed_by`, `reviewed_at`, `review_reason`, `created_at`)
- `public.profiles` (`id`, `display_name`, `programme_id`, `admission_year`, `suspended_at`, `suspension_reason`), `auth.users` (`id`, `email`, `email_confirmed_at` — admin user directory and support review display only), `public.user_roles` (`user_id`, `role_code`, `granted_by`, `granted_at`), `public.moderator_scopes` (`user_id`, `programme_id`, `admission_year`, `assigned_by`, `assigned_at`)
- `public.support_requests` (`id`, `user_id`, `category`, `requested_year`, `reason`, `status`, `reviewed_by`, `review_reason`, `reviewed_at`, `created_at`)
- `public.resources` (`id`, `uploader_id`, `offering_id`, `title`, `status`, `pending_since`, `updated_at`), `public.moderation_queue` view, `public.resource_reports`, `public.search_no_results` (`id`, `query`, `created_at`), and `public.audit_log` (`id`, `actor_id`, `entity_type`, `entity_id`, `action`, `reason`, `details`, `created_at`).

## Error Handling / Failure Modes
- `ApiError` `401 unauthorized` -> `router.replace("/login?next=/admin")`.
- `ApiError` `403 email_not_verified` -> `router.replace("/login?verify=1")`.
- `ApiError` `403 profile_incomplete` -> `router.replace("/onboarding")`.
- `ApiError` `403 account_suspended` -> `router.replace("/profile?suspended=1")`.
- Client-side validation rejects blank/over-500-char `reason`, invalid UUID filters (`actor_id`, `entity_id`, `resolved_id`), invalid `duration_years`/`year` bounds, or self-revoke/self-suspend before issuing API calls.
- Backend `409 conflict` (e.g., normalized course code collision `CS 330` vs `cs-330`, duplicate offering, self-lockout, already-reviewed support/catalogue request) and `422 validation_error` surface inline in the active panel without discarding unsaved form inputs.
- `Promise.allSettled` on overview/tab loads isolates partial failures so an unavailable `moderation-search` analytics call does not block `identity-catalogue` user/domain administration.

## Config / Env
- None directly (relies on `NEXT_PUBLIC_API_URL` via `frontend/src/lib/api/client.ts`).

## Test Notes
- Component tests (`src/app/admin/page.test.tsx` via Vitest + `@testing-library/react` with mocked `api` and `next/navigation`):
  - Non-admin (`student` or `moderator`-only) renders `"Administrator access required"` without invoking `api.admin.getStats`; unverified/incomplete/suspended accounts redirect before rendering admin controls.
  - Overview tab renders `AdminStats` counters and `top_no_result_searches`.
  - Moderation tab calls `api.admin.permanentlyDeleteResource(id, reason)` only after confirmation and non-empty `reason`, and disables `"Approve & Publish"` when `is_own_upload === true`.
  - Catalogue tab blocks `createCampus` / `createAllowedDomain` when `reason` is blank, submits valid payloads with `reason`, calls `mergeOfferings` and displays `reassigned_resources`, and enforces `resolved_id` when approving `"pending_admin"` `CatalogueRequest`s.
  - Users tab disables self-suspend and self-admin-revoke on the logged-in admin row (`me.id === user.id`), and submits `replaceModeratorScopes` with `{ scopes, reason }`.
  - Support tab submits `api.admin.reviewSupportRequest(id, { approve: true, reason })` and refreshes the list.
  - Audit tab validates UUID filters (`actor_id`, `entity_id`) and forwards `entity_type` / `action` filters to `api.admin.listAuditLogs`.
