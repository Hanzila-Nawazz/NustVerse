# `frontend/src/app/(app)/courses/page.tsx`

## Purpose
Authenticated academic course directory and cascading browser served at `/courses` (`CAT1`, `CAT2`, `CAT6`, `SRCH1`, `SRCH2`, `NOTF4`, `PER2`, `PER4`). Lets verified students browse NUST courses across the Campus -> School -> Programme hierarchy, filter by normalized course code (`CS 330` / `CS-330` / `cs330`), title, or alias, follow/unfollow courses for new-resource notifications, and jump straight into course offerings or published resources.

**Architectural & Contradiction Reconciliation**:
- **Route-group & Shell Alignment (`AppShell` vs legacy `(app)/layout.tsx`)**: `(app)` is a Next.js App Router route group omitted from URLs, so this file serves **`/courses`**. Per `frontend/src/app/(app)/moderator/page.tsx.md` and `frontend/src/components/layout/AppShell.tsx`, pages wrap content in `<AppShell initialProfile={profile}>` rather than relying on the deprecated `(app)/layout.tsx` (`Navbar`/`Sidebar`), and must not collide with any duplicate `frontend/src/app/courses/page.tsx`.
- **Fixes 4 contradictions from the earlier thin stub**:
  1. **Canonical API client & DTOs (`client.ts`, `types.ts`, `catalogue_repo.go`)**: Replaces `frontend/src/lib/api/identity.ts` and unbacked `offering_count`/`resource_count` card fields with canonical `api` methods (`api.profile.getMe`, `api.catalogue.listCampuses`, `listSchools`, `listProgrammes`, `listCourses`, `api.notifications.listCourseFollows`, `followCourse`, `unfollowCourse`) and canonical `Course` DTO fields (`id`, `school_id`, `school_abbreviation`, `code`, `normalized_code`, `title`, `is_active`). *(Note: `public.courses` and `repository.Course` do not currently return pre-aggregated offering or resource counts; if needed later, extend `CatalogueRepo.ListCourses` explicitly rather than assuming unbacked fields.)*
  2. **No semester grouping (`CAT2` approved refinement, `PROJECT_CONTEXT.md`, `academic-catalogue.md`)**: Shared courses (`public.programme_courses`) render freely under every linked programme without any semester grouping or curriculum history.
  3. **Defaults to student's programme but allows unrestricted cross-school browsing (`CAT2`, `academic-catalogue.md`)**: Pre-selects `profile.campus_id`, `profile.school_id`, and `profile.programme_id` on initial hydration while letting the student clear any level to browse all campuses, schools, and programmes across NUST.
  4. **Explicit `20`/page pagination & normalized search (`PER4`, `SRCH1`, `SRCH2`)**: Paginates `api.catalogue.listCourses` (`per_page: 20`) with `pagination.has_more` and supports debounced `q` filtering matched against `normalized_code`, `title`, and `course_aliases`.

## Imports
- `"use client"` directive at top of file.
- `import { Suspense, useCallback, useEffect, useMemo, useState } from "react"`
- `import Link from "next/link"`
- `import { useRouter, useSearchParams } from "next/navigation"`
- `import { AlertCircle, Bell, BellOff, BookOpen, ChevronLeft, ChevronRight, ExternalLink, Filter, Loader2, RotateCcw, Search } from "lucide-react"`
- `import { AppShell } from "@/components/layout/AppShell"`
- `import { api, ApiError } from "@/lib/api/client"`
- `import type { Campus, Course, CourseQueryParams, MyProfile, Programme, School } from "@/lib/api/types"`

## Exports
```tsx
export default function CoursesPage(): React.JSX.Element;
```

Internal subcomponents, constants & helpers (wrapped in `<Suspense>` for Next.js 15 `useSearchParams()`):
```tsx
function CoursesPageContent(): React.JSX.Element;
```
```ts
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const DEFAULT_PER_PAGE = 20;

interface CourseFilterState {
  campusId: string;
  schoolId: string;
  programmeId: string;
  q: string;
  page: number;
}

function isValidUuid(value: unknown): value is string;
function buildCourseSearchQuery(filters: CourseFilterState): CourseQueryParams;
function buildCoursesUrl(filters: CourseFilterState): string;
```

## Connections to Other Files
- Wrapped in `<AppShell initialProfile={profile}>` (`frontend/src/components/layout/AppShell.tsx`).
- Protected at edge by `frontend/src/middleware.ts` (`AUTH4`, `PROF1`: blocks guests, unverified users, incomplete profiles, and suspended accounts).
- Calls `frontend/src/lib/api/client.ts` (with types from `frontend/src/lib/api/types.ts`):
  - `api.profile.getMe()` (`services/identity-catalogue/internal/handler/profile.go`)
  - `api.catalogue.listCampuses(false)`, `listSchools({ campus_id })`, `listProgrammes({ school_id })`, `listCourses(params)` (`services/identity-catalogue/internal/handler/catalogue.go`)
  - `api.notifications.listCourseFollows({ page: 1, per_page: 100 })`, `followCourse(courseId)`, `unfollowCourse(courseId)` (`services/moderation-search/internal/handler/notification.go`).
- Links to:
  - `/courses/${course.id}` (`frontend/src/app/(app)/courses/[courseId]/page.tsx`) when course offerings detail view is enabled
  - `/search?course_id=${course.id}` (`frontend/src/app/search/page.tsx`) to browse published resources directly
  - `/contribute` (`frontend/src/app/contribute/page.tsx`) if a course needs a resource contribution or missing-course request.

## Endpoints / Logic Owned
- **Initial Hydration & Default Hierarchy Selection**:
  - On mount, concurrently calls `api.profile.getMe()`, `api.catalogue.listCampuses(false)`, and `api.notifications.listCourseFollows({ page: 1, per_page: 100 })` (`Promise.allSettled`).
  - Handles account guards: `401` -> `/login?next=/courses`, `!profile.is_profile_complete` -> `/onboarding`, `profile.is_suspended` -> `/profile?suspended=1`.
  - Initializes hierarchy filters from URL search params (`?campus_id=`, `?school_id=`, `?programme_id=`, `?q=`, `?page=`) when valid UUIDs are present; otherwise defaults to the student's own `profile.campus_id`, `profile.school_id`, and `profile.programme_id` (with a `"Show All NUST Courses"` reset button).
- **Cascading Campus -> School -> Programme Selects (`CAT1`, `CAT2`)**:
  - Changing `campusId`: clears `schoolId`, `programmeId`, `schools`, and `programmes`; resets `page = 1`; fetches `api.catalogue.listSchools({ campus_id: campusId || undefined })`.
  - Changing `schoolId`: clears `programmeId` and `programmes`; resets `page = 1`; fetches `api.catalogue.listProgrammes({ school_id: schoolId || undefined })`.
  - Changing `programmeId` or `q` (debounced `250ms` for text input, max `120` chars): resets `page = 1` and updates URL via `router.replace(buildCoursesUrl(next), { scroll: false })`.
- **Course List Fetching & Abortable Search (`CAT6`, `SRCH1`, `SRCH2`, `PER4`)**:
  - Creates an `AbortController` per filter/page change and calls `api.catalogue.listCourses({ school_id: schoolId || undefined, programme_id: programmeId || undefined, q: trimmedQ || undefined, page, per_page: 20 }, { signal })`.
  - Supports normalized code matching (`CS 330`, `CS-330`, `cs330`), title matching, and course alias matching server-side in `CatalogueRepo.ListCourses`.
  - Renders course cards showing `course.code`, `course.title`, `course.school_abbreviation`, follow/unfollow toggle button (`NOTF4`), `"View Offerings"` (`/courses/${course.id}`), and `"Browse Resources"` (`/search?course_id=${course.id}`).
  - Renders pagination controls (`Previous` when `page > 1`, `Next` when `pagination.has_more === true`, plus `pagination.total` count).
- **Optimistic Course Follow (`NOTF4`)**:
  - `handleToggleFollow(courseId)`: optimistically toggles membership in `followedCourseIds`, calls `api.notifications.followCourse(courseId)` or `unfollowCourse(courseId)` guarded by `pendingFollowIds`, and rolls back on `ApiError`.

## DB Tables & Columns Touched
None directly from the browser; consumes Kong-fronted endpoints reading:
- `public.campuses` (`id`, `code`, `name`, `city`, `is_active`)
- `public.schools` (`id`, `campus_id`, `name`, `abbreviation`, `is_active`)
- `public.programmes` (`id`, `school_id`, `name`, `duration_years`, `is_active`)
- `public.courses` (`id`, `school_id`, `code`, `normalized_code`, `title`, `is_active`)
- `public.programme_courses` (`programme_id`, `course_id`)
- `public.course_aliases` (`course_id`, `alias`)
- `public.course_follows` (`user_id`, `course_id`, `created_at`)
- `public.profiles` (`id`, `programme_id`, `suspended_at`).

## Error Handling
- `ApiError` `401 unauthorized` -> `router.replace("/login?next=/courses")`.
- `ApiError` `403 profile_incomplete` -> `router.replace("/onboarding")`; `403 account_suspended` -> `router.replace("/profile?suspended=1")`.
- `AbortError` from cancelled rapid typing/filter switches is silently ignored.
- Malformed UUIDs in `?campus_id=`, `?school_id=`, or `?programme_id=` are sanitized via `isValidUuid` before issuing API calls (`400` prevention).
- Course list or cascade dropdown errors render a scoped inline alert with a `"Retry"` action without clearing active search text.
- Failed `followCourse` / `unfollowCourse` mutations roll back `followedCourseIds` and show a dismissible error banner.

## Config / Env Vars
- None directly (relies on `NEXT_PUBLIC_API_URL` via `frontend/src/lib/api/client.ts`).

## Test Notes
- Component tests (`src/app/(app)/courses/page.test.tsx` via Vitest + `@testing-library/react` with mocked `api`, `next/navigation`, and `useSearchParams`):
  - Initializes filters to the authenticated student's `campus_id`, `school_id`, and `programme_id` when URL params are absent and calls `api.catalogue.listCourses` with `per_page: 20`.
  - Selecting a different Campus clears School/Programme selections and calls `api.catalogue.listSchools({ campus_id })`.
  - Typing `"cs330"` in the search input resets `page` to `1` and forwards `q: "cs330"` to `listCourses`.
  - Clicking `"Follow"` / `"Following"` invokes `api.notifications.followCourse` / `unfollowCourse` and rolls back on `ApiError`.
  - Clicking `"Reset filters"` clears `campusId`, `schoolId`, `programmeId`, and `q` to allow cross-school catalogue browsing (`CAT2`).
