# `frontend/src/app/users/[id]/page.tsx`

## Purpose
Privacy-aware public student contributor profile page at `/users/[id]` (`PROF3`, `PROF6`, `SEC7`, `supabase/migrations/20261125000200_create_users_and_roles.sql`). Displays a verified student's public academic identity (`display_name`, computed `year_tag`, `campus_code`, `school_abbreviation`, `programme_name`, `admission_year`), conditionally visible optional fields (`section`, `residence` only when opted in and returned by `public.profile_directory`), and contribution impact counters (`published_resource_count`, `helpful_vote_total`) inside `<AppShell>`, without ever exposing private email addresses, account status, or unpublished contributions.

**Architectural & Contradiction Reconciliation**:
- **Canonical API & Shell integration**: Uses `api.profile.getPublicProfile(id)` and `api.profile.getMe()` from `frontend/src/lib/api/client.ts` (NOT deprecated `frontend/src/lib/api/identity.ts`), consumes `PublicProfile` / `MyProfile` from `frontend/src/lib/api/types.ts`, and wraps content in `<AppShell initialProfile={me}>` (`frontend/src/components/layout/AppShell.tsx`).
- **Permissive 8-4-4-4-12 UUID guard**: Validates route param `id` against standard hexadecimal UUID syntax (`/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i`, matching Go `uuid.Parse` in `httputil.ParseUUIDParam`) so valid synthetic seed UUIDs and RFC 4122 UUIDs both resolve cleanly while malformed IDs short-circuit without hitting the API.

## Imports
- `"use client"` directive at top of file.
- `import { useCallback, useEffect, useState } from "react"`
- `import Link from "next/link"`
- `import { useParams, useRouter } from "next/navigation"`
- `import { AlertCircle, ArrowLeft, Award, BookOpen, Building2, GraduationCap, Home, Loader2, Settings, ThumbsUp, User } from "lucide-react"`
- `import { AppShell } from "@/components/layout/AppShell"`
- `import { api, ApiError } from "@/lib/api/client"`
- `import type { MyProfile, PublicProfile } from "@/lib/api/types"`

## Exports
```tsx
export default function PublicUserProfilePage(): React.JSX.Element;
```

Internal constants & helpers:
```ts
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isValidUuid(value: unknown): value is string;
function formatResidenceLabel(residence?: string): string | null;
```

## Connections to Other Files
- Wrapped in `<AppShell initialProfile={me}>` (`frontend/src/components/layout/AppShell.tsx`).
- Calls `frontend/src/lib/api/client.ts`:
  - `api.profile.getPublicProfile(id)` -> `GET /api/v1/users/{id}` (`services/identity-catalogue/internal/handler/profile.go` -> `GetPublicProfile`)
  - `api.profile.getMe()` -> `GET /api/v1/me/profile` (hydrates `AppShell` nav/unread count and detects self-view `me?.id === profile.id`).
- Consumes `PublicProfile` and `MyProfile` from `frontend/src/lib/api/types.ts`.
- Navigated to from:
  - `frontend/src/components/resource/ResourceCard.tsx` (`/users/${resource.uploader_id}`)
  - `frontend/src/app/resources/[id]/page.tsx` (`/users/${detail.uploader_id}`)
  - `frontend/src/app/profile/page.tsx` (`"Preview Public Profile"` link)
  - `frontend/src/app/moderator/page.tsx` and `frontend/src/app/admin/page.tsx` (contributor inspection links).
- Links to `/profile` (`"Edit Privacy & Profile"`), `/contribute` (`"Manage Contributions"`), and `/search` (`"Back to Search"` / browse published resources).

## Endpoints / Logic Owned
*(Next.js App Router client page at `/users/[id]` — owns no backend API routes.)*

- **UUID Guard & Concurrent Fetch (`loadProfile`)**:
  - Reads `id` from `useParams<{ id: string }>()`.
  - If `!isValidUuid(id)`, skips API requests and renders `"Student profile not found or unavailable"` with a `"Back to Search"` (`/search`) link.
  - Otherwise sets `loading = true` and executes `Promise.allSettled([api.profile.getPublicProfile(id), api.profile.getMe()])` with cancellation/stale-response guard on `id` change.
  - Inspects `meResult`: if fulfilled, passes `me` into `<AppShell initialProfile={me}>`; if `!me.is_profile_complete && !me.is_suspended`, redirects to `/onboarding`.
  - Inspects `profileResult`: if fulfilled, sets `profile` (`PublicProfile`).
- **Loading & Self-View State**:
  - While `loading`, renders an accessible loading indicator (`Loader2` spinner / skeleton card) inside `<AppShell>`.
  - When `me?.id === profile.id`, displays a subtle `"This is your public profile"` banner with links to `/profile` (`"Edit Privacy & Profile"`) and `/contribute` (`"Manage Contributions"`).
- **Privacy-Aware Academic Identity (`PROF2`, `PROF3`, `SEC7`)**:
  - Displays `profile.display_name` and optional `profile.year_tag` badge (`"Freshie"`, `"Sophomore"`, `"Junior"`, `"Year 4"`, `"Senior (OG)"`, `"Alumni"` computed by `public.profile_directory`).
  - Displays optional academic hierarchy fields when present: `campus_code`, `school_abbreviation`, `programme_name`, and `admission_year` (`"Batch ${profile.admission_year}"`).
  - Conditionally renders `Section ${profile.section}` **only** when `profile.section` is truthy/non-empty (masked server-side by `public.profile_directory` via `profiles.show_section`).
  - Conditionally renders `formatResidenceLabel(profile.residence)` (`"Hostellite"` for `"hostellite"`, `"Day Scholar"` for `"day_scholar"`) **only** when `profile.residence` is truthy/non-empty (`profiles.show_residence`).
  - Never accesses, expects, or renders `email`, `roles`, `moderator_scopes`, `batch_self_changes`, `suspended_at`, `suspension_reason`, or draft/rejected/hidden counts (`SEC7`).
- **Contribution Impact Summary (`PROF6`)**:
  - Renders two summary cards:
    1. `Published Resources`: `profile.published_resource_count` (`status = 'published'` only).
    2. `Helpful Votes Received`: `profile.helpful_vote_total` (votes across published resources only).
  - Includes navigation back to `/search` (`ArrowLeft`).

## DB Tables & Columns Touched
- None directly from browser; consumes backend endpoints backed by:
  - `GET /api/v1/users/{id}` (`public.profile_directory`, `public.profiles`, `public.programmes`, `public.schools`, `public.campuses`, `public.resources`, `public.helpful_votes`)
  - `GET /api/v1/me/profile` (`auth.users` for caller only, `public.profiles`, `public.user_roles`, `public.moderator_scopes`).

## Error Handling
- Inspects `ApiError` from `profileResult` (or `meResult` auth failures):
  - `401 unauthorized` -> `router.replace(`/login?next=${encodeURIComponent(`/users/${id}`)}`)`.
  - `403 email_not_verified` -> `router.replace("/login?verify=1")`.
  - `403 profile_incomplete` -> `router.replace("/onboarding")`.
  - `403 account_suspended` -> `router.replace("/profile?suspended=1")`.
  - `404 not_found` (non-existent user, incomplete profile, or suspended target user) -> renders `"Student profile not found or unavailable"` empty state with `"Back to Search"` (`/search`) link.
  - `429 rate_limited` or transient `500`/network failure -> renders inline `AlertCircle` error card with a `"Retry"` button calling `loadProfile()`.

## Config / Env Vars
- None directly (relies on `NEXT_PUBLIC_API_URL` via `frontend/src/lib/api/client.ts`).

## Test Notes
- Component tests (`src/app/users/[id]/page.test.tsx` via Vitest + `@testing-library/react` with mocked `api`, `next/navigation`, and `AppShell`):
  - Malformed UUID param (`/users/not-a-uuid`) renders not-found state without invoking `api.profile.getPublicProfile`.
  - `404 not_found` renders `"Student profile not found or unavailable"` with link to `/search`.
  - `401` and `403 profile_incomplete` / `403 account_suspended` trigger the expected `router.replace` redirects.
  - Renders `display_name`, `year_tag` (`"Year 4"` / `"Senior (OG)"`), `campus_code`, `school_abbreviation`, `programme_name`, `published_resource_count`, and `helpful_vote_total`, and omits `section` / `residence` labels when absent.
  - Formats `residence: "day_scholar"` as `"Day Scholar"` and `residence: "hostellite"` as `"Hostellite"` when visible.
  - Self-view (`me.id === profile.id`) displays `"This is your public profile"` banner and `"Edit Privacy & Profile"` link to `/profile`.
