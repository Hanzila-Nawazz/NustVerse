# `frontend/src/app/profile/page.tsx`

## Purpose
Authenticated student profile settings, privacy controls, one-time admission batch self-correction, suspension status view, and general support request center served at `/profile` (`PROF1-6`, `SEC7`, `20261125000200`, `20261125000900`, `20261125001200`). Wrapped in `<AppShell initialProfile={profile}>`, renders read-only academic hierarchy (`campus`, `school`, `programme`, computed `year_tag`), editable `display_name`, `section`, `residence`, and visibility toggles (`show_section`, `show_residence`), enforces the single-use `changeOwnBatch` policy (`batch_self_changes === 0`), and enables both active and suspended students to inspect `suspension_reason` and submit/track `"account_issue"`, `"batch_correction"`, `"feedback"`, and `"other"` support requests.

**Architectural & Contradiction Reconciliation**:
- **Canonical batch endpoint path (`router.go.md`, `handler/profile.go.md`)**: Fixes the earlier reference from `POST /api/v1/me/profile/batch` to **`POST /api/v1/me/batch`** (called via `api.profile.changeOwnBatch(admissionYear)`).
- **`Asia/Karachi` admission year bounds (`profile_service.go.md`, `20261125000200`)**: `validateYearRange` validates `1900 <= year <= currentKarachiYear() + 1` in `Asia/Karachi` (`UTC+5`) to stay synchronized with `profile_service.go` and `onboarding/page.tsx`.

## Imports
- `"use client"` directive at top of file.
- `import { Suspense, useCallback, useEffect, useState, type FormEvent } from "react"`
- `import Link from "next/link"`
- `import { useRouter, useSearchParams } from "next/navigation"`
- `import { AlertCircle, AlertTriangle, CheckCircle2, ExternalLink, Eye, EyeOff, HelpCircle, Loader2, Shield, UserCheck } from "lucide-react"`
- `import { AppShell } from "@/components/layout/AppShell"`
- `import { api, ApiError } from "@/lib/api/client"`
- `import type { MyProfile, PageMeta, ResidenceType, SupportRequest, SupportRequestCategory, SupportRequestStatus } from "@/lib/api/types"`

## Exports
```tsx
export default function ProfilePage(): React.JSX.Element;
```

Internal subcomponents, constants & helpers:
```tsx
function ProfilePageContent(): React.JSX.Element;
```
```ts
const SUPPORT_CATEGORIES: ReadonlyArray<{ value: SupportRequestCategory; label: string }>;
const SUPPORT_STATUS_META: Record<SupportRequestStatus, { label: string; className: string }>;

interface ProfileEditErrors {
  display_name?: string;
  section?: string;
  residence?: string;
  general?: string;
}

interface SupportFormErrors {
  category?: string;
  requested_year?: string;
  reason?: string;
  general?: string;
}

function currentKarachiYear(referenceDate?: Date): number;
function validateYearRange(year: number, referenceDate?: Date): boolean;
```

## Connections to Other Files
- Wrapped in `<AppShell initialProfile={profile}>` (`frontend/src/components/layout/AppShell.tsx`).
- Calls `frontend/src/lib/api/client.ts` (routed via Kong `infra/kong/kong.yml` -> `services/identity-catalogue/internal/router/router.go` -> `services/identity-catalogue/internal/handler/profile.go`):
  - `api.profile.getMe({ signal })`
  - `api.profile.upsertMe(input)`
  - `api.profile.changeOwnBatch(admissionYear)`
  - `api.profile.createSupportRequest(input)`
  - `api.profile.listMySupportRequests({ page, per_page: 20 }, { signal })`
- Consumes `MyProfile`, `PageMeta`, `ResidenceType`, `SupportRequest`, `SupportRequestCategory`, and `SupportRequestStatus` from `frontend/src/lib/api/types.ts`.
- Navigated to from:
  - `frontend/src/middleware.ts` and `frontend/src/components/layout/AppShell.tsx` (`"Profile"` nav item and suspension banner appeal link)
  - `onboarding/page.tsx`, `dashboard/page.tsx`, `search/page.tsx`, `resources/[id]/page.tsx`, `contribute/page.tsx`, and `notifications/page.tsx` when `403 account_suspended` redirects to `/profile?suspended=1`.
- Links to `/users/${profile.id}` (`frontend/src/app/users/[id]/page.tsx`) so active students can preview their public contributor profile (`PROF6`).

## Endpoints / Logic Owned
- **API Endpoints Consumed**:
  | Method | Path | Request Payload / Query | Success Status & Response Shape |
  |---|---|---|---|
  | `GET` | `/api/v1/me/profile` | None | `200 OK` -> `MyProfile` |
  | `PUT` | `/api/v1/me/profile` | `UpsertProfileInput` (omits `programme_id` and `admission_year` so immutable checks never trip `409`) | `200 OK` -> `MyProfile` |
  | `POST` | `/api/v1/me/batch` | `{ admission_year: number }` | `200 OK` -> `MyProfile` |
  | `POST` | `/api/v1/me/support-requests` | `CreateSupportRequestInput` (`{ category, requested_year?, reason }`) | `201 Created` -> `SupportRequest` |
  | `GET` | `/api/v1/me/support-requests` | `?page=<int>&per_page=20` | `200 OK` -> `ListResponse<SupportRequest>` |

- **Profile & Support Bootstrap**:
  - Wraps `ProfilePageContent` in `<Suspense>` because `useSearchParams()` reads `?suspended=1` safely under Next.js 15 App Router.
  - Concurrently (`Promise.allSettled` with `AbortController`) calls `api.profile.getMe()` and `api.profile.listMySupportRequests({ page: supportPage, per_page: 20 })` on mount.
  - Account-state handling:
    - If `!profile.email_verified`: `router.replace("/login?verify=1")`.
    - If `!profile.is_profile_complete && !profile.is_suspended`: `router.replace("/onboarding")`.
    - If `profile.is_suspended` (or `?suspended=1` once `profile.is_suspended` confirms): renders a prominent suspension panel displaying `profile.suspended_at` and `profile.suspension_reason`, disables profile-edit and batch-change forms, hides the public-profile preview link, and pre-selects `category = "account_issue"` in the support request form (`20261125000900`). If `!profile.has_profile`, informs the user that initial onboarding must exist before creating support records (`support_requests.user_id` FK).
- **Profile & Privacy Editing (`PROF3`, `SEC7`)**:
  - Displays read-only account summary: `email` (visible strictly on `/profile` to the owner, never exposed on `/users/[id]`), `campus_name`, `school_name`, `programme_name`, `admission_year`, `year_tag`, `roles`, and `moderator_scopes` (`programme_name`, `admission_year`, `assigned_at` when `"moderator"` role is present).
  - Editable form fields: `display_name` (`1..120` chars after trim), `section` (`<= 30` chars, optional), `residence` (`"" | "hostellite" | "day_scholar"`), `show_section` (`boolean`), and `show_residence` (`boolean`).
  - Submits `api.profile.upsertMe({ display_name: trimmedName, section: trimmedSection || null, residence: residence || null, show_section, show_residence })` and updates local `profile` state (propagated to `<AppShell initialProfile={profile}>`).
- **One-Time Batch Self-Correction (`PROF4`)**:
  - Rendered only when `!profile.is_suspended && profile.is_profile_complete`.
  - When `profile.batch_self_changes === 0`: provides an admission-year selector/input validated by `validateYearRange` (`1900 <= year <= currentKarachiYear() + 1`, and distinct from current `profile.admission_year`) plus a clear notice explaining that self-correction is allowed **once**; submits `api.profile.changeOwnBatch(newYear)` and updates `profile` (`admission_year`, `year_tag`, `batch_self_changes: 1`).
  - When `profile.batch_self_changes >= 1`: renders `"Self-service batch correction already used"` badge and directs the student to submit a `"batch_correction"` support request (`PROF5`).
- **Support Requests Intake & History (`PROF5`, `20261125000900`, `20261125001200`)**:
  - Supports `category` (`"batch_correction"`, `"account_issue"`, `"feedback"`, `"other"`), conditional `requested_year` input (rendered and required iff `category === "batch_correction"`, omitted from payload otherwise to satisfy `support_requests_year_check`), and `reason` (`1..2000` chars after trim).
  - Blocks duplicate `"batch_correction"` submissions client-side when an open `pending` `"batch_correction"` request is already present in `supportRequests` (mirroring `support_requests_pending_batch_key`).
  - Submits `api.profile.createSupportRequest(payload)`, refreshes/prepends the created `SupportRequest`, and renders paginated history (`20`/page) displaying `category`, `requested_year`, `reason`, `status`, `review_reason`, `reviewed_at`, and `created_at`.

## DB Tables & Columns Touched
None directly from the browser; backed via HTTP endpoints by `services/identity-catalogue/internal/repository/profile_repo.go`:
- `public.profiles` (`id`, `display_name`, `programme_id`, `admission_year`, `section`, `residence`, `show_section`, `show_residence`, `batch_self_changes`, `suspended_at`, `suspension_reason`, `created_at`, `updated_at`)
- `public.profile_directory` (`id`, `display_name`, `programme_id`, `school_id`, `campus_id`, `admission_year`, `section`, `residence`, `year_tag`)
- `public.user_roles`, `public.moderator_scopes`, `public.programmes`, `public.schools`, `public.campuses`, `auth.users` (`email`, `email_confirmed_at`)
- `public.support_requests` (`id`, `user_id`, `category`, `requested_year`, `reason`, `status`, `reviewed_by`, `review_reason`, `reviewed_at`, `created_at`)
- SQL function `app_private.change_own_batch(uuid, smallint)`.

## Error Handling
- `ApiError` `401 unauthorized` -> `router.replace("/login?next=/profile")`.
- `ApiError` `403 email_not_verified` -> `router.replace("/login?verify=1")`.
- `ApiError` `403 profile_incomplete` -> `router.replace("/onboarding")` (unless `profile.is_suspended` is true).
- `ApiError` `422 validation_error` on `upsertMe`, `changeOwnBatch`, or `createSupportRequest` -> binds `err.details` to inline `ProfileEditErrors` / `SupportFormErrors` (falling back to `err.message` in `general`).
- `ApiError` `409 conflict` on `changeOwnBatch` (self-change limit exhausted) or `createSupportRequest` (existing pending `batch_correction`) -> refreshes `getMe()` / `listMySupportRequests()` and renders clear conflict feedback.
- `ApiError` `429 rate_limited` -> renders cooldown prompt using `err.retryAfterSeconds`.

## Config / Env Vars
- None directly; consumes `NEXT_PUBLIC_API_URL` via `frontend/src/lib/api/client.ts`.

## Test Notes
- Component tests (`src/app/profile/page.test.tsx` via Vitest + `@testing-library/react` with mocked `api` and `next/navigation`):
  - Renders `display_name`, `email`, `programme_name`, `year_tag`, and privacy toggles matching initial `MyProfile`.
  - Submitting edited `display_name` and `show_section: true` calls `api.profile.upsertMe` (without `programme_id` or `admission_year`) and displays saved confirmation.
  - When `batch_self_changes === 0`, submitting a new year calls `api.profile.changeOwnBatch(newYear)` and disables the self-change form afterward; when `batch_self_changes === 1`, hides/disables self-change.
  - `validateYearRange` validates against `Asia/Karachi` calendar year + 1.
  - Support request form requires `requested_year` only when `category === "batch_correction"`, omits `requested_year` for `"account_issue"`, prevents duplicate pending `"batch_correction"`, and renders `review_reason` on reviewed rows.
  - Suspended profile (`is_suspended: true`) renders `suspension_reason`, disables profile editing and batch self-change, pre-selects `"account_issue"`, and still allows submitting an `"account_issue"` support request.
