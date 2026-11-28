# `frontend/src/app/(app)/admin/page.tsx`

## Purpose
Administrator governance, academic catalogue management, user/role/scope administration, escalated and hidden resource handling, support request triage, audit-log inspection, and platform analytics workspace served at `/admin` (`ADM1-5`, `AUTH1`, `CAT1-6`, `MOD1`, `MOD6`, `MOD7`, `PROF5`, `SRCH9`, `MNT3`). Enforces administrator-only access, validates a mandatory audit reason on every mutating action, and coordinates privileged endpoints across `identity-catalogue` and `moderation-search`.

**Architectural & Contradiction Reconciliation**:
- **Route-group collision & canonical path**: In Next.js App Router, `(app)` is a route group omitted from URLs, so `frontend/src/app/(app)/admin/page.tsx` and `frontend/src/app/admin/page.tsx` both resolve to **`/admin`** and **cannot coexist** in the same build. Per `blueprint/CHECKLIST.md`, `frontend/src/components/layout/AppShell.tsx`, `frontend/src/middleware.ts`, and `frontend/src/app/admin/page.tsx.md`, **`frontend/src/app/admin/page.tsx`** is the canonical file path (or if `(app)` route-group folders are chosen instead, this file is the sole `/admin` page, `frontend/src/app/admin/page.tsx` must not exist, and outer `<AppShell>` is omitted if `(app)/layout.tsx` provides it).
- **Fixes 5 contradictions from the earlier thin stub**:
  1. **Consolidates the 7 stub sections into the canonical 6-tab workspace (`overview`, `moderation`, `catalogue`, `users`, `support`, `audit`)**: Matches `frontend/src/app/admin/page.tsx.md`, `frontend/src/lib/api/client.ts`, `services/identity-catalogue/internal/handler/admin.go`, and `services/moderation-search/internal/handler/{moderation,search}.go`.
  2. **Adds escalated queue (`>72h`) & permanent deletion (`MOD7`, `ADM3`)**: Supports reviewing escalated pending uploads (`GET /api/v1/admin/moderation/escalated`), inspecting quarantine-safe metadata (`GET /api/v1/moderation/resources/{id}` — never serving quarantine files per `CHK7`), restoring/archiving hidden resources (`GET /api/v1/admin/resources/hidden`), and permanently deleting resources (`DELETE /api/v1/admin/resources/{id}`) with required reason.
  3. **Exact `audit_log` & `support_requests` schema (`20261125000400`, `20261125000900`, `20261125001200`)**: Uses `actor_id`, `entity_type`, `entity_id`, `action`, `reason`, `details`, `created_at` (NOT `target_type`/`target_id`) and unified `support_requests` (`category` in `batch_correction|account_issue|feedback|other`, `requested_year`, `reason`, `review_reason`).
  4. **Mandatory audit reason on every admin write (`ADM4`, `PROJECT_CONTEXT.md`)**: Enforces `validateRequiredReason` (`1..500` chars) on catalogue mutations, domain updates, offering merges, role/scope grants/revocations, suspensions, support reviews, and permanent resource deletions.
  5. **Catalogue request final resolution (`CAT5`, `20261125001100`)**: Integrates `pending_admin` catalogue request resolution (`approved` with `resolved_id` or `rejected` with `reason`) plus `mergeOfferings` for consolidating `"Not sure"` offerings (`CAT3`).

## Imports
- `"use client"` directive at top of file.
- `import { Suspense, useCallback, useEffect, useState } from "react"`
- `import Link from "next/link"`
- `import { useRouter, useSearchParams } from "next/navigation"`
- `import { Activity, AlertCircle, AlertTriangle, BarChart3, CheckCircle2, ChevronLeft, ChevronRight, Database, FileWarning, History, LifeBuoy, Loader2, RefreshCw, Search, ShieldAlert, ShieldCheck, Trash2, UserCheck, UserX } from "lucide-react"`
- `import { AppShell } from "@/components/layout/AppShell"`
- `import { api, ApiError } from "@/lib/api/client"`
- `import type { AdminStats, AdminUserSummary, AllowedEmailDomain, AuditLogEntry, Campus, CatalogueRequest, Course, CourseDetail, CourseOffering, HiddenResourceSummary, Instructor, ModerationDecision, ModerationQueueItem, ModerationResourceDetail, ModeratorScopeInput, MyProfile, NoResultQuerySummary, Programme, ResourceType, RoleCode, School, SupportRequestAdminView, SupportRequestCategory, SupportRequestStatus, Tag, Term } from "@/lib/api/types"`

## Exports
```tsx
export default function AdminPage(): React.JSX.Element;
```

Internal subcomponents, types & helpers (wrapped in `<Suspense>` for Next.js 15 `useSearchParams()`):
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

function isValidUuid(value: unknown): value is string;
function validateRequiredReason(reason: string): string | null;
function parseAdminTab(raw: string | null): AdminTab;
```

## Connections to Other Files
- Wrapped in `<AppShell initialProfile={profile}>` (`frontend/src/components/layout/AppShell.tsx`) rather than legacy `(app)/layout.tsx` (omit outer `<AppShell>` only if `(app)/layout.tsx` provides it).
- Route-protected at edge by `frontend/src/middleware.ts` (`administrator` role required in `profile.roles`).
- Calls `frontend/src/lib/api/client.ts` (consuming contracts from `frontend/src/lib/api/types.ts`):
  - `api.profile.getMe()` -> `services/identity-catalogue/internal/handler/profile.go`
  - `api.admin.*` -> `services/identity-catalogue/internal/handler/admin.go` (campuses, schools, programmes, courses, programme links, aliases, instructors, school links, terms, offerings, `mergeOfferings`, resource types, allowed domains, tags, users, roles, moderator scopes, suspend/unsuspend, support requests, audit logs, stats) and `services/moderation-search/internal/handler/{moderation,search}.go` (`listHiddenResources`, `listEscalatedQueue`, `permanentlyDeleteResource`, `listNoResultQueries`)
  - `api.catalogue.*` (`listCampuses(true)`, `listSchools`, `listProgrammes`, `listCourses`, `getCourse`, `listInstructors`, `listTerms`, `listResourceTypes(true)`, `listOfferings`, `listTags(true)`, `listRequestQueue`, `reviewRequest`) -> `services/identity-catalogue/internal/handler/catalogue.go`
  - `api.moderation.getDetail(resourceId)`, `api.moderation.reviewResource(resourceId, input)` -> `services/moderation-search/internal/handler/moderation.go`.
- Links to `/moderator`, `/users/[id]`, `/resources/[id]`, and `/dashboard`.

## Endpoints / Logic Owned
- **Administrator Role Guard & Tab Routing (`ADM1-5`)**:
  - Fetches `api.profile.getMe()` on mount and verifies `profile.roles.includes("administrator")`. Non-administrators (including `"moderator"`-only users) see `"Administrator access required"` (`403`) with `<Link href="/dashboard">` without firing privileged API calls.
  - Reads `?tab=overview|moderation|catalogue|users|support|audit` via `useSearchParams()` inside `<Suspense>`.
- **Overview & No-Result Search Analytics (`ADM5`, `SRCH9`)**:
  - Loads `api.admin.getStats()` (`GET /api/v1/admin/stats`) and `api.admin.listNoResultQueries({ page, per_page: 20 })` (`GET /api/v1/admin/no-result-queries`).
  - Renders user/resource/queue KPIs (`total_users`, `verified_active_users`, `suspended_users`, `published_resources`, `pending_review_resources`, `hidden_resources`, `check_failed_resources`, `pending_support_requests`, `pending_catalogue_moderator`, `pending_catalogue_admin`) and `top_no_result_searches` / paginated zero-result queries (`query`, `hit_count`, `last_seen`).
- **Escalated & Hidden Resource Governance (`ADM3`, `MOD5`, `MOD7`)**:
  - Loads `api.admin.listEscalatedQueue` (`GET /api/v1/admin/moderation/escalated`) and `api.admin.listHiddenResources` (`GET /api/v1/admin/resources/hidden`).
  - Opens quarantine-safe `api.moderation.getDetail(resourceId)` (`GET /api/v1/moderation/resources/{id}`, never downloading quarantine blobs per `CHK7`) to publish/request changes/reject escalated items or restore (`"published"`), archive (`"archived"`), or permanently delete (`DELETE /api/v1/admin/resources/{id}` with confirmation + `reason`) hidden items.
- **Academic Catalogue, Domains, Offering Merge & Requests (`ADM1`, `AUTH1`, `CAT1-6`, `MNT3`)**:
  - Validates non-empty trimmed `reason` via `validateRequiredReason` on every create/update/link/unlink/merge call.
  - Manages `structure` (campuses/schools/programmes CRUD + `is_active` toggle), `courses` (courses CRUD + `programme_courses` links + `course_aliases`), `instructors` (instructors CRUD + `instructor_schools` links), `terms_offerings` (`createTerm`, `createOffering` with nullable `term_id`/`instructor_id`, `mergeOfferings`), `types_tags_domains` (`resource_types`, `tags`, `allowed_email_domains` with optional `school_id`/`clear_school`), and `requests` (`pending_admin` `catalogue_requests` resolved via `api.catalogue.reviewRequest`).
- **Users, Roles, Moderator Scopes & Suspensions (`ADM2`, `MOD1`)**:
  - Paginated `api.admin.listUsers` (`q`, `role`, `is_suspended`, `programme_id`, `page`, `per_page: 20`).
  - Grants/revokes `"moderator"` / `"administrator"` roles, replaces `moderator_scopes` (`{ programme_id, admission_year }[]`), and suspends/unsuspends accounts with required `reason`. Blocks self-suspend and self-admin-revoke (`user.id === profile.id`).
- **Support Request Review (`PROF5`, `20261125000900`, `20261125001200`)**:
  - Paginated `api.admin.listSupportRequests` (`status`, `category`); resolves pending items with `{ approve, reason }` (`POST /api/v1/admin/support-requests/{id}/review`).
- **Immutable Audit Log Browser (`ADM4`, `MOD6`)**:
  - Paginated `api.admin.listAuditLogs({ actor_id, entity_type, entity_id, action, page, per_page: 20 })` (`GET /api/v1/admin/audit-logs`), displaying `created_at`, `actor_name`/`actor_id`, `entity_type`, `entity_id`, `action`, `reason`, and JSON `details`.

## DB Tables & Columns Touched
None directly from browser; consumes `/api/v1/admin/*`, `/api/v1/catalogue/*`, and `/api/v1/moderation/*` backed by:
- `public.campuses`, `public.schools`, `public.programmes`, `public.courses`, `public.programme_courses`, `public.course_aliases`, `public.instructors`, `public.instructor_schools`, `public.terms`, `public.course_offerings`, `public.resource_types`, `public.tags`, `public.allowed_email_domains`
- `public.profiles` (`id`, `display_name`, `programme_id`, `admission_year`, `suspended_at`, `suspension_reason`), `public.user_roles` (`user_id`, `role_code`, `granted_by`, `granted_at`), `public.moderator_scopes` (`user_id`, `role_code`, `programme_id`, `admission_year`, `assigned_by`, `assigned_at`), `auth.users`
- `public.support_requests` (`id`, `user_id`, `category`, `requested_year`, `reason`, `status`, `reviewed_by`, `review_reason`, `reviewed_at`, `created_at`)
- `public.catalogue_requests` (`id`, `resource_id`, `requester_id`, `programme_id`, `kind`, `proposed_name`, `proposed_code`, `details`, `status`, `resolved_course_id`, `resolved_instructor_id`, `resolved_term_id`, `resolved_resource_type_id`, `reviewed_by`, `reviewed_at`, `review_reason`)
- `public.resources`, `public.moderation_queue`, `public.search_no_results` (`id`, `query`, `created_at`), and `public.audit_log` (`id`, `actor_id`, `entity_type`, `entity_id`, `action`, `reason`, `details`, `created_at`).

## Error Handling
- `ApiError` `401 unauthorized` -> `router.replace("/login?next=/admin")`.
- `ApiError` `403 profile_incomplete` -> `router.replace("/onboarding")`; `403 account_suspended` -> `router.replace("/profile?suspended=1")`.
- Client-side guards reject blank `reason`, malformed UUID filters (`actor_id`, `entity_id`), and self-lockout/self-suspend before sending requests.
- `409 conflict` (duplicate normalized course code, self-revoke, already-reviewed request) and `422 validation_error` render inline in the active form without losing unsaved edits.
- `Promise.allSettled` isolates `moderation-search` analytics/queue errors from `identity-catalogue` administration tabs.

## Config / Env Vars
- None directly (relies on `NEXT_PUBLIC_API_URL` via `frontend/src/lib/api/client.ts`).

## Test Notes
- Component tests (`src/app/(app)/admin/page.test.tsx` via Vitest + `@testing-library/react` with mocked `api` and `next/navigation`):
  - Non-admin (`student` or `moderator` only) renders `"Administrator access required"` without invoking `api.admin.getStats`.
  - Overview tab renders `AdminStats` counters and `top_no_result_searches`.
  - Moderation tab enforces confirmation + non-empty `reason` before calling `api.admin.permanentlyDeleteResource`.
  - Catalogue tab prevents submitting `createCampus` / `createAllowedDomain` without `reason`.
  - Users tab blocks self-suspend and self-admin-revoke on `user.id === profile.id` and submits `replaceModeratorScopes`.
  - Support and Audit tabs submit `reviewSupportRequest` and forward `entity_type`/`entity_id`/`action` filters to `listAuditLogs`.
