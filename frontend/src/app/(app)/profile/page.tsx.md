# `frontend/src/app/(app)/profile/page.tsx`

## Purpose
Authenticated student profile settings, privacy controls, one-time batch self-correction, suspension appeal view, and support request center served at `/profile` (`PROF1-6`, `ADM2`, `SEC7`, `20261125000200`, `20261125000900`, `20261125001200`). Wrapped in `<AppShell>`, displays locked academic hierarchy (`campus`, `school`, `programme`, computed `year_tag`), editable `display_name`, `section`, `residence`, and visibility toggles, enforces the single-use `changeOwnBatch` policy, and allows even suspended accounts to inspect `suspension_reason` and submit `"account_issue"` appeals or `"batch_correction"` support requests.

**Architectural & Contradiction Reconciliation**:
- **Route-group collision & canonical path**: In Next.js App Router, `(app)` is a route group omitted from URLs, so `frontend/src/app/(app)/profile/page.tsx` and `frontend/src/app/profile/page.tsx` both resolve to **`/profile`** and **cannot coexist** in the same build. Per `blueprint/CHECKLIST.md`, `frontend/src/components/layout/AppShell.tsx`, `frontend/src/middleware.ts`, and `frontend/src/app/profile/page.tsx.md`, **`frontend/src/app/profile/page.tsx`** is the canonical file path (or if `(app)` route-group folders are chosen instead, this file is the sole `/profile` page and `frontend/src/app/profile/page.tsx` must not exist). Both specifications define the identical component contract.
- **Fixes 5 contradictions from the earlier thin stub**:
  1. **Moves Notification Inbox & Email Preferences to `/notifications` (`NOTF5`, `NOTF6`)**: The earlier stub placed notification preferences and unread inbox controls inside `/profile`. Those live exclusively on `frontend/src/app/notifications/page.tsx` (`/notifications`); `/profile` provides a convenient link to `/notifications` instead of duplicating inbox state.
  2. **Uses `<AppShell initialProfile={profile}>` (`AppShell.tsx`)**: Replaces legacy `(app)/layout.tsx` (`Navbar` + `Sidebar`).
  3. **Replaces legacy batch modal with `changeOwnBatch` + Support Request Center (`PROF4`, `PROF5`, `20261125000900`)**: Uses `api.profile.changeOwnBatch(newYear)` (`POST /api/v1/me/profile/batch` -> `app_private.change_own_batch`) while `batch_self_changes === 0`, and provides the `support_requests` form (`"batch_correction"`, `"account_issue"`, `"feedback"`, `"other"`) + paginated request history showing `review_reason`.
  4. **Suspended-account containment & appeal workflow (`ADM2`, `middleware.ts`)**: When `profile.is_suspended === true` (or `?suspended=1`), renders `suspended_at` and `suspension_reason`, locks profile-edit and batch-self-change forms, and pre-selects `"account_issue"` in the support form so the user can appeal.
  5. **Adds missing profile fields & public preview link (`PROF3`, `PROF6`, `MOD1`, `SEC7`)**: Displays read-only `email` (owner-only, never exposed publicly), `roles`, `moderator_scopes` (for moderators), and a `"Preview Public Profile"` link to `/users/${profile.id}`.

## Imports
- `"use client"` directive at top of file.
- `import { Suspense, useCallback, useEffect, useState, type FormEvent } from "react"`
- `import Link from "next/link"`
- `import { useRouter, useSearchParams } from "next/navigation"`
- `import { AlertCircle, AlertTriangle, Bell, CheckCircle2, ExternalLink, Eye, EyeOff, HelpCircle, Loader2, Shield, UserCheck } from "lucide-react"`
- `import { AppShell } from "@/components/layout/AppShell"`
- `import { api, ApiError } from "@/lib/api/client"`
- `import type { MyProfile, ResidenceType, SupportRequest, SupportRequestCategory, SupportRequestStatus } from "@/lib/api/types"`

## Exports
```tsx
export default function ProfilePage(): React.JSX.Element;
```

Internal subcomponents, constants & helpers (wrapped in `<Suspense>` for Next.js 15 `useSearchParams()`):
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

function validateYearRange(year: number, referenceDate?: Date): boolean;
```

## Connections to Other Files
- Wrapped in `<AppShell initialProfile={profile}>` (`frontend/src/components/layout/AppShell.tsx`) rather than legacy `frontend/src/app/(app)/layout.tsx`.
- Protected at edge by `frontend/src/middleware.ts` (allows verified incomplete/suspended users to visit `/profile`, while blocking unauthenticated/unverified users).
- Calls `frontend/src/lib/api/client.ts` (consuming types from `frontend/src/lib/api/types.ts`):
  - `api.profile.getMe()`, `api.profile.upsertMe(input)`, `api.profile.changeOwnBatch(admissionYear)`, `api.profile.createSupportRequest(input)`, `api.profile.listMySupportRequests({ page, per_page: 20 })` (`services/identity-catalogue/internal/handler/profile.go` / `support.go`).
- Links to `/users/${profile.id}` (`frontend/src/app/users/[id]/page.tsx`) and `/notifications` (`frontend/src/app/notifications/page.tsx`).

## Endpoints / Logic Owned
- **Profile & Support Bootstrap**:
  - Concurrently (`Promise.allSettled`) calls `api.profile.getMe()` and `api.profile.listMySupportRequests({ page: supportPage, per_page: 20 })`.
  - If `!profile.is_profile_complete && !profile.is_suspended`: redirects `router.replace("/onboarding")`.
  - If `profile.is_suspended` (or `?suspended=1`): renders high-visibility suspension banner with `profile.suspended_at` and `profile.suspension_reason`, disables profile-edit and batch-self-change controls, and pre-selects `category = "account_issue"` in the Support Requests form.
- **Academic Summary & Privacy-Controlled Editing (`PROF3`, `PROF4`, `MOD1`, `SEC7`)**:
  - Read-only card: `email` (never shown on `/users/[id]`), `campus_name`, `school_name`, `programme_name`, `admission_year`, `year_tag`, `roles`, and `moderator_scopes` (`programme_name`, `admission_year`).
  - Editable form: `display_name` (`1..120` chars), `section` (optional, `<= 30` chars), `residence` (`"" | "hostellite" | "day_scholar"`), `show_section` (`boolean`), `show_residence` (`boolean`).
  - Submits `api.profile.upsertMe({ display_name, section: trimmedSection || null, residence: residence || null, show_section, show_residence })` and refreshes local `profile`.
- **One-Time Batch Self-Correction (`PROF4`)**:
  - Shown when `!profile.is_suspended && profile.is_profile_complete`.
  - When `profile.batch_self_changes === 0`: provides `newYear` input (`validateYearRange`: `1900 .. currentYear + 1`) and explicit confirmation dialog/checkbox warning that self-correction may be used only **once**; submits `api.profile.changeOwnBatch(newYear)` and updates `profile`.
  - When `profile.batch_self_changes >= 1`: renders `"Self-service batch correction already used"` badge and directs student to `"Batch correction"` in the Support Request Center (`PROF5`).
- **Support Request Center (`PROF5`, `20261125000900`, `20261125001200`)**:
  - Category select: `"batch_correction"`, `"account_issue"`, `"feedback"`, `"other"`.
  - Conditional `requested_year` input rendered and validated (`validateYearRange`) **only** when `category === "batch_correction"` (omitted/`undefined` otherwise to satisfy `support_requests_year_check`).
  - `reason` textarea (`1..2000` chars).
  - Disables submitting a second `"batch_correction"` when an open `status === "pending"` `"batch_correction"` request exists (mirroring `support_requests_pending_batch_key`).
  - Renders paginated request history (`category`, `requested_year`, `reason`, `status`, `review_reason`, `reviewed_at`, `created_at`).

## DB Tables & Columns Touched
- None directly from browser; consumes Kong-fronted endpoints touching:
  - `GET/PUT /api/v1/me/profile` -> `public.profiles` (`id`, `display_name`, `programme_id`, `admission_year`, `section`, `residence`, `show_section`, `show_residence`, `batch_self_changes`, `suspended_at`, `suspension_reason`), `public.profile_directory`, `public.user_roles`, `public.moderator_scopes`, `auth.users` (`email`).
  - `POST /api/v1/me/profile/batch` -> `app_private.change_own_batch(uuid, smallint)`.
  - `GET/POST /api/v1/me/support-requests` -> `public.support_requests` (`id`, `user_id`, `category`, `requested_year`, `reason`, `status`, `reviewed_by`, `review_reason`, `reviewed_at`, `created_at`).

## Error Handling
- `ApiError` `401 unauthorized` -> `router.replace("/login?next=/profile")`.
- `ApiError` `403 email_not_verified` -> `router.replace("/verify")` / `/login?verify=1`.
- `ApiError` `422 validation_error` -> binds `err.details` to inline `ProfileEditErrors` / `SupportFormErrors`.
- `ApiError` `409 conflict` (exhausted batch self-change or duplicate open `batch_correction`) -> refreshes `getMe()` / `listMySupportRequests()` and renders clear inline conflict banner.
- `ApiError` `429 rate_limited` -> displays cooldown message with `retryAfterSeconds`.

## Config / Env Vars
- None directly (relies on `NEXT_PUBLIC_API_URL` via `frontend/src/lib/api/client.ts`).

## Test Notes
- Component tests (`src/app/profile/page.test.tsx` via Vitest + `@testing-library/react` with mocked `api` and `next/navigation`):
  - Displays `display_name`, `programme_name`, `year_tag`, `email`, and link to `/notifications` (without rendering notification inbox widgets inline).
  - Editing `display_name` and toggling `show_section: true` invokes `api.profile.upsertMe`.
  - When `batch_self_changes === 0`, submitting a valid batch year calls `api.profile.changeOwnBatch(newYear)` after confirmation; when `batch_self_changes === 1`, disables self-change and points to support requests.
  - Support form requires `requested_year` for `"batch_correction"`, omits it for `"account_issue"`, prevents duplicate pending `"batch_correction"`, and displays `review_reason` on reviewed items.
  - Suspended profile (`is_suspended: true`) renders `suspension_reason`, disables profile editing, and still permits submitting an `"account_issue"` appeal.
