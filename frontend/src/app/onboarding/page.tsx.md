# `frontend/src/app/onboarding/page.tsx`

## Purpose
Mandatory first-time academic profile onboarding page served at `/onboarding` (`AUTH4`, `PROF1`, `PROF2`, `PROF3`, `PROF4`, `CAT1`, `PROJECT_CONTEXT.md`). Blocks verified students from browsing resources, searching, or uploading until they provide their display name, cascading academic hierarchy (`Campus -> School -> Programme`), and admission batch (`admission_year`), optionally set `section` / `residence` visibility preferences, and persist their profile via `PUT /api/v1/me/profile` — which inserts into `public.profiles` and triggers automatic `'student'` role assignment in `public.user_roles` (`20261125000200`).

**Architectural & Contradiction Reconciliation**:
- **Catalogue bootstrap route gating (`router.go.md` & `auth.go.md`)**: The earlier `onboarding/page.tsx.md` draft stated `ListCampuses`, `ListSchools`, and `ListProgrammes` were mounted under `RequireVerifiedEmail`, whereas `services/pkg/middleware/auth.go.md` has no `RequireVerifiedEmail` middleware (verification is checked via `Actor.EmailVerified` inside `RequireCompleteProfile`) and `services/identity-catalogue/internal/router/router.go.md` currently mounts all `/api/v1/catalogue/*` routes under `Authenticate + RequireCompleteProfile`. Because onboarding users have `is_profile_complete === false`, `GET /api/v1/catalogue/campuses`, `GET /api/v1/catalogue/schools`, and `GET /api/v1/catalogue/programmes` **must** be mounted behind `Authenticate` + an email-verified guard (without `RequireCompleteProfile`) in `services/identity-catalogue/internal/router/router.go` so `/onboarding` does not receive `403 profile_incomplete`.
- **September academic rollover in `Asia/Karachi` (`20261125000200`)**: `computePreviewYearTag` aligns with `public.profile_directory` and `public.platform_settings` (`academic_year_start_month = 9`, `upload_timezone = 'Asia/Karachi'`), computing the academic calendar year in `Asia/Karachi` (`UTC+5`) and rendering `"Freshie"` (`<= 1`), `"Sophomore"` (`2`), `"Junior"` (`3`), `"Year 4"` (`4` for 5-year programmes), `"Senior (OG)"` (`study_year === duration_years`), and `"Alumni"` (`> duration_years`).
- **Optional `section` / `residence` normalization**: Empty inputs normalize to `null` (not `""`) in `UpsertProfileInput` to satisfy `public.profiles` check constraints (`length(section) BETWEEN 1 AND 30` and `residence IN ('hostellite', 'day_scholar')`).

## Imports
- `"use client"` directive at top of file.
- `import { useEffect, useMemo, useRef, useState, type FormEvent } from "react"`
- `import { useRouter } from "next/navigation"`
- `import { AlertCircle, Building2, CheckCircle2, Eye, EyeOff, GraduationCap, Loader2, LogOut } from "lucide-react"`
- `import { api, ApiError } from "@/lib/api/client"`
- `import type { Campus, MyProfile, Programme, ResidenceType, School, UpsertProfileInput } from "@/lib/api/types"`
- `import { signOutSession } from "@/lib/supabase/client"`

## Exports
```tsx
export default function OnboardingPage(): React.JSX.Element;
```

Internal helpers & types:
```ts
interface OnboardingFormErrors {
  display_name?: string;
  campus_id?: string;
  school_id?: string;
  programme_id?: string;
  admission_year?: string;
  section?: string;
  residence?: string;
  general?: string;
}

function getKarachiDateParts(referenceDate?: Date): { year: number; month: number };
function buildAdmissionYearOptions(referenceDate?: Date): number[];
function computePreviewYearTag(
  admissionYear: number,
  durationYears: number,
  referenceDate?: Date
): string;
```

## Connections to Other Files
- **API client & types**:
  - Uses `api.profile.getMe`, `api.profile.upsertMe`, `api.catalogue.listCampuses`, `api.catalogue.listSchools`, and `api.catalogue.listProgrammes` plus `ApiError` from `frontend/src/lib/api/client.ts`.
  - Uses `Campus`, `School`, `Programme`, `ResidenceType`, `UpsertProfileInput`, and `MyProfile` from `frontend/src/lib/api/types.ts`.
- **Supabase Auth**:
  - Uses `signOutSession` from `frontend/src/lib/supabase/client.ts` so a student signed into the wrong account can sign out and redirect to `/login`.
- **Navigation & route guards**:
  - Destination for `!is_profile_complete` users from `frontend/src/middleware.ts`, `frontend/src/components/layout/AppShell.tsx`, `frontend/src/app/(auth)/login/page.tsx`, `frontend/src/app/(auth)/verify/page.tsx`, and `frontend/src/app/profile/page.tsx`.
  - Navigates to `/dashboard` (`frontend/src/app/dashboard/page.tsx`) upon completion, or `/profile?suspended=1` (`frontend/src/app/profile/page.tsx`) if suspended.
- **Backend handlers & services**:
  - `services/identity-catalogue/internal/handler/profile.go` (`GetMe`, `UpsertMe`) -> `services/identity-catalogue/internal/service/profile_service.go` -> `services/identity-catalogue/internal/repository/profile_repo.go`.
  - `services/identity-catalogue/internal/handler/catalogue.go` (`ListCampuses`, `ListSchools`, `ListProgrammes`) -> `services/identity-catalogue/internal/service/catalogue_service.go` -> `services/identity-catalogue/internal/repository/catalogue_repo.go`.
  - Routed via Kong (`infra/kong/kong.yml`) to `services/identity-catalogue/internal/router/router.go`.

## Endpoints / Logic Owned
- **API Endpoints Consumed**:
  | Method | Path | Request Payload / Query | Success Status & Response Shape |
  |---|---|---|---|
  | `GET` | `/api/v1/me/profile` | None (`Authorization: Bearer <jwt>`) | `200 OK` -> `MyProfile` |
  | `GET` | `/api/v1/catalogue/campuses` | `?include_inactive=false` | `200 OK` -> `ItemsResponse<Campus>` (`{ items: Campus[] }`) |
  | `GET` | `/api/v1/catalogue/schools` | `?campus_id=<uuid>&include_inactive=false` | `200 OK` -> `ItemsResponse<School>` (`{ items: School[] }`) |
  | `GET` | `/api/v1/catalogue/programmes` | `?school_id=<uuid>&include_inactive=false` | `200 OK` -> `ItemsResponse<Programme>` (`{ items: Programme[] }`) |
  | `PUT` | `/api/v1/me/profile` | `UpsertProfileInput` JSON | `200 OK` -> `MyProfile` |
- **Initial Account & Catalogue Bootstrap**:
  - On mount (using an `AbortController` cleaned up on unmount), concurrently fetches `api.profile.getMe()` and `api.catalogue.listCampuses(false)`.
  - Account-state redirects before showing form:
    - If `!profile.email_verified`: `router.replace("/login?verify=1")`.
    - If `profile.is_suspended`: `router.replace("/profile?suspended=1")`.
    - If `profile.is_profile_complete`: `router.replace("/dashboard")`.
  - Pre-fills `display_name` from `profile.display_name` (when present) and pre-selects `campus_id`, `school_id`, `programme_id`, `admission_year`, `section`, `residence`, `show_section`, and `show_residence` if partially populated.
- **Cascading Academic Hierarchy (`CAT1`, `PROF1`)**:
  - Selecting `campusId` clears `schoolId` and `programmeId`, resets `schools` and `programmes` lists, aborts any in-flight school/programme fetch, and fetches `api.catalogue.listSchools({ campus_id: campusId, include_inactive: false })`.
  - Selecting `schoolId` clears `programmeId`, resets `programmes`, aborts any in-flight programme fetch, and fetches `api.catalogue.listProgrammes({ school_id: schoolId, include_inactive: false })`.
  - Submits **only** `programme_id` in `UpsertProfileInput`; `school_id` and `campus_id` are derived authoritatively in SQL via `public.profile_directory` (`20261125000200`) and never duplicated on `public.profiles`.
- **Admission Batch & Live Year Tag Preview (`PROF2`, `PROF4`)**:
  - `buildAdmissionYearOptions` offers `karachiYear + 1` down to `karachiYear - 10`, plus a manual numeric entry mode bounded to `1900..karachiYear + 1` for alumni (`profiles.admission_year CHECK (admission_year BETWEEN 1900 AND 9999)`).
  - `computePreviewYearTag` mirrors `public.profile_directory` (`study_year = karachiYear - (karachiMonth < 9 ? 1 : 0) - admissionYear + 1`):
    - `study_year > duration_years` -> `"Alumni"`
    - `study_year === duration_years` -> `"Senior (OG)"`
    - `study_year <= 1` -> `"Freshie"`
    - `study_year === 2` -> `"Sophomore"`
    - `study_year === 3` -> `"Junior"`
    - otherwise -> `` `Year ${study_year}` `` (e.g., `"Year 4"` for a 5-year programme).
  - Displays a clear notice that `programme_id` cannot be changed self-service after onboarding and `admission_year` allows only **1** self-service correction (`PROF4`) before requiring an admin support request (`PROF5`).
- **Optional Fields & Privacy Controls (`PROF3`)**:
  - `section`: optional text input (`1..30` characters when non-empty after trim).
  - `residence`: optional `<select>` (`""` / `"hostellite"` / `"day_scholar"`).
  - `show_section` and `show_residence`: toggle switches defaulting to `false` (matching SQL `DEFAULT false`), labeled as controlling visibility on `/users/[id]` and resource cards.
- **Validation & Submit**:
  - Client-side validation checks `trimmedDisplayName.length` in `1..120`, non-empty `campusId` / `schoolId` / `programmeId`, integer `admissionYear` in `1900..karachiYear + 1`, and `trimmedSection.length <= 30`.
  - Sends `api.profile.upsertMe({ display_name: trimmedDisplayName, programme_id: programmeId, admission_year: admissionYear, section: trimmedSection || null, residence: residence || null, show_section: showSection, show_residence: showResidence })`.
  - On `200 OK`, calls `router.refresh()` (so `middleware.ts` and RSC wrappers observe `is_profile_complete: true` and `'student'` role) and navigates via `router.replace("/dashboard")`.
- **Sign Out Action**:
  - Header button invokes `await signOutSession()` and `router.replace("/login")` in case the user authenticated with the wrong account.

## DB Tables & Columns Touched
None directly from the browser; backend endpoints read/write:
- `public.campuses` (`id`, `code`, `name`, `city`, `is_active`)
- `public.schools` (`id`, `campus_id`, `name`, `abbreviation`, `is_active`)
- `public.programmes` (`id`, `school_id`, `name`, `duration_years`, `is_active`)
- `public.profiles` (`id`, `display_name`, `programme_id`, `admission_year`, `section`, `residence`, `show_section`, `show_residence`, `batch_self_changes`, `suspended_at`, `suspension_reason`)
- `public.user_roles` (`user_id`, `role_code` — `'student'` inserted automatically by `app_private.assign_student_role()` trigger on `INSERT` into `public.profiles`)
- `public.profile_directory` view (`year_tag`, `school_id`, `campus_id`) and `public.platform_settings` (`academic_year_start_month = 9`, `upload_timezone = 'Asia/Karachi'`)
- `auth.users` (`id`, `email`, `email_confirmed_at`).

## Error Handling
- `ApiError` `401 unauthorized` -> `router.replace("/login?next=/onboarding")`.
- `ApiError` `403 email_not_verified` -> `router.replace("/login?verify=1")`.
- `ApiError` `403 account_suspended` -> `router.replace("/profile?suspended=1")`.
- `ApiError` `422 validation_error` -> maps `err.details` keys (`display_name`, `programme_id`, `admission_year`, `section`, `residence`) to inline `OnboardingFormErrors` (falling back to `err.message` in `general`).
- `ApiError` `409 conflict` -> re-fetches `api.profile.getMe()` (handles concurrent completion in another tab -> `/dashboard`) or renders `err.message` inline.
- `ApiError` `429 rate_limited` -> renders retry countdown using `err.retryAfterSeconds`.
- Cascading `listSchools` / `listProgrammes` failures ignore `AbortError` and display an inline retry button for the failed dropdown without resetting `display_name` or other entered fields.

## Config / Env Vars
- None directly; relies on:
  - `NEXT_PUBLIC_API_URL` (via `frontend/src/lib/api/client.ts`)
  - `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` (via `frontend/src/lib/supabase/client.ts`).

## Test Notes
- Component tests (`src/app/onboarding/page.test.tsx` via Vitest + `@testing-library/react` with mocked `api`, `signOutSession`, and `next/navigation`):
  - Redirects immediately to `/dashboard` when `getMe()` returns `is_profile_complete: true`, and to `/profile?suspended=1` when `is_suspended: true`.
  - Selecting Campus A fetches `listSchools({ campus_id: "campus-a", include_inactive: false })`; selecting School 1 fetches `listProgrammes({ school_id: "school-1", include_inactive: false })`; changing Campus resets School and Programme selections and ignores stale responses from aborted earlier fetches.
  - Rejects blank `display_name`, missing `programme_id`, `section > 30` chars, or out-of-range `admission_year` client-side without calling `upsertMe`.
  - Submitting valid onboarding payload invokes `api.profile.upsertMe` with trimmed `display_name`, `programme_id`, `admission_year`, `section: null` (when blank), `residence: null` (when unset), `show_section: false`, `show_residence: false`, calls `router.refresh()`, and navigates to `/dashboard`.
  - `computePreviewYearTag` returns `"Year 4"` for year 4 of a 5-year programme, `"Senior (OG)"` for year 4 of a 4-year programme, `"Alumni"` past `duration_years`, and respects September rollover in `Asia/Karachi` (`2026-08-31` vs `2026-09-01`).
  - Maps `422 validation_error` (`details.display_name`) onto inline field error and handles `Sign out` click via `signOutSession()`.
