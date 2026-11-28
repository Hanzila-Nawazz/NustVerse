# `frontend/src/app/(app)/courses/[courseId]/page.tsx`

## Purpose
Individual academic course workspace served at `/courses/[courseId]` (`CAT2`, `CAT3`, `CAT4`, `SRCH1-8`, `RES1`, `NOTF4`, `PER2`, `PER4`). Displays authoritative course metadata (`code`, `normalized_code`, `title`, `school_abbreviation`, `aliases`, linked `programmes`), groups all registered `course_offerings` by term and instructor (including `"Not sure"` unknown term/instructor combinations per `CAT3`), lets verified students browse published resources for the whole course or filter down to a specific term, instructor, resource type, or sort order, and provides a one-click Follow/Unfollow toggle (`NOTF4`) and `"Contribute Resource"` shortcut.

**Architectural & Contradiction Reconciliation**:
- **Route-group & Shell Alignment (`AppShell` vs `(app)/layout.tsx`)**: `(app)` is a Next.js App Router route group omitted from URLs, so this file resolves to **`/courses/[courseId]`** (linked from `frontend/src/app/(app)/courses/page.tsx`). Consistent with `courses/page.tsx`, wraps content in `<AppShell>` (`frontend/src/components/layout/AppShell.tsx`) rather than relying solely on the deprecated `(app)/layout.tsx` (`Navbar`/`Sidebar`) split; if the `(app)/layout.tsx` group layout is adopted instead, remove the outer `<AppShell>` wrapper from individual `(app)` pages to avoid double chrome.
- **Fixes 5 contradictions from the earlier thin stub**:
  1. **Removes non-existent `courses.description` column (`20261125000100_create_academic_catalogue.sql`)**: `public.courses` contains `id`, `school_id`, `code`, `normalized_code`, `title`, `is_active`, and `created_at` — there is **no** `description` column on `courses`. Renders `code`, `title`, `school_abbreviation`, `aliases`, and linked `programmes` from `CourseDetail` instead.
  2. **Replaces legacy `identity.ts` / `resource.ts` (`resource.listByOffering`) with canonical `client.ts` & `types.ts`**: Uses `api.catalogue.getCourse(courseId)`, `api.catalogue.listOfferings({ course_id: courseId, page: 1, per_page: 100 })`, `api.catalogue.listResourceTypes(false)`, `api.search.searchResources({ course_id: courseId, term_id, instructor_id, type_id, sort, page })`, and `api.notifications.{listCourseFollows, followCourse, unfollowCourse}` from `frontend/src/lib/api/client.ts`.
  3. **Supports `"Not sure"` offerings without dropping NULL rows (`CAT3`, `20261125000100`)**: `CourseOffering` allows `term_id`/`term_season`/`term_year` and `instructor_id`/`instructor_name` to be `undefined` (`NULL` in SQL). Groups unknown offerings under `"Term: Not sure"` and `"Instructor: Not sure"`, and passes `term_id` / `instructor_id` filters to `api.search.searchResources` only when defined.
  4. **Preserves `CAT2` free-browsing refinement (`PROJECT_CONTEXT.md`, `academic-catalogue.md`)**: Shared `programme_courses` links are rendered as plain programme badges without semester numbers or taught-batch labels on offerings.
  5. **Guest & onboarding boundary (`PROJECT_CONTEXT.md`, `AUTH4`, `PROF1`)**: Protected at the edge by `frontend/src/middleware.ts` and client-side via `401`/`403` `ApiError` handling; guests never fetch or view course resources.

## Imports
- `"use client"` directive at top of file.
- `import { useCallback, useEffect, useMemo, useState } from "react"`
- `import Link from "next/link"`
- `import { useParams, useRouter, useSearchParams } from "next/navigation"`
- `import { AlertCircle, ArrowLeft, Bell, BellOff, BookOpen, Calendar, ChevronDown, ChevronLeft, ChevronRight, GraduationCap, Loader2, PlusCircle, Search, Tag as TagIcon, User } from "lucide-react"`
- `import { AppShell } from "@/components/layout/AppShell"`
- `import { ResourceCard } from "@/components/resource/ResourceCard"`
- `import { api, ApiError } from "@/lib/api/client"`
- `import type { CourseDetail, CourseOffering, ResourceType, SearchResultItem, SearchSort, TermSeason } from "@/lib/api/types"`

## Exports
```tsx
export default function CourseDetailPage(): React.JSX.Element;
```

Internal constants, types & helpers:
```ts
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const UNKNOWN_KEY = "__unknown__";
const SEASON_ORDER: Record<TermSeason, number> = { Winter: 4, Fall: 3, Summer: 2, Spring: 1 };

interface TermOfferingGroup {
  termKey: string;
  termId?: string;
  termLabel: string;
  sortYear: number;
  sortSeason: number;
  offerings: CourseOffering[];
}

function isValidUuid(value: unknown): value is string;
function groupOfferingsByTerm(offerings: CourseOffering[]): TermOfferingGroup[];
function formatOfferingChipLabel(offering: CourseOffering): string;
```

## Connections to Other Files
- Wrapped in `<AppShell>` (`frontend/src/components/layout/AppShell.tsx`).
- Reached from `frontend/src/app/(app)/courses/page.tsx` (`"View Offerings"` -> `/courses/${course.id}`), `frontend/src/app/dashboard/page.tsx`, and `frontend/src/components/layout/Sidebar.tsx`.
- Embeds `<ResourceCard showCourse={false} />` (`frontend/src/components/resource/ResourceCard.tsx`) so cards display offering term/instructor/type/stats without repeating the course code on every card.
- Calls `frontend/src/lib/api/client.ts` (with contracts from `frontend/src/lib/api/types.ts`):
  - `api.catalogue.getCourse(courseId)` & `api.catalogue.listOfferings({ course_id: courseId, page: 1, per_page: 100 })` & `api.catalogue.listResourceTypes(false)` -> `services/identity-catalogue/internal/handler/catalogue.go`
  - `api.search.searchResources({ course_id: courseId, ... }, { signal })` -> `services/moderation-search/internal/handler/search.go`
  - `api.notifications.listCourseFollows({ page: 1, per_page: 100 })`, `followCourse(courseId)`, `unfollowCourse(courseId)` -> `services/moderation-search/internal/handler/notification.go`.
- Links to:
  - `/courses` (`frontend/src/app/(app)/courses/page.tsx`)
  - `/resources/${item.id}` (`frontend/src/app/resources/[id]/page.tsx`)
  - `/search?course_id=${courseId}` (`frontend/src/app/search/page.tsx`)
  - `/contribute?course_id=${courseId}` (`frontend/src/app/contribute/page.tsx`).

## Endpoints / Logic Owned
- **Route Parameter Validation & Initial Hydration**:
  - Reads `courseId` via `useParams<{ courseId: string }>()`. If `!isValidUuid(courseId)`, immediately renders an invalid/not-found course card with `<Link href="/courses">` without firing API calls.
  - On mount, runs `Promise.allSettled` for:
    1. `api.catalogue.getCourse(courseId)` (`CourseDetail`)
    2. `api.catalogue.listOfferings({ course_id: courseId, page: 1, per_page: 100 })` (`CourseOffering[]`)
    3. `api.catalogue.listResourceTypes(false)` (`ResourceType[]`)
    4. `api.notifications.listCourseFollows({ page: 1, per_page: 100 })` (determines `isFollowing`)
  - Note: if `course.is_active === false`, displays an `"Inactive / Archived Course"` notice banner while still rendering historical offerings and published resources.
- **Course Header & Follow Toggle (`CAT1`, `CAT2`, `CAT4`, `NOTF4`)**:
  - Displays `course.code`, `course.title`, `course.school_abbreviation`, `aliases` badges (`course.aliases.map(a => a.alias)`), and shared `programmes` badges (`course.programmes.map(p => p.name)` — no semester grouping).
  - `"Follow Course"` / `"Following"` button optimistically toggles `isFollowing`, guarded by `pendingFollow`, calling `api.notifications.followCourse(courseId)` or `unfollowCourse(courseId)`, and rolling back on `ApiError`.
  - `"Contribute Resource"` CTA links to `/contribute?course_id=${course.id}`.
- **Term & Instructor Offerings Grouping (`CAT3`)**:
  - `groupOfferingsByTerm(offerings)` groups rows by `offering.term_id ?? UNKNOWN_KEY`, sorting known terms newest-first (`term_year DESC`, then `SEASON_ORDER`) and placing `"Term: Not sure"` (`UNKNOWN_KEY`) last; within each term group, sorts offerings by `instructor_name ?? "Not sure"`.
  - Clicking an offering chip sets `selectedTermId = offering.term_id ?? ""` and `selectedInstructorId = offering.instructor_id ?? ""` (or selects an offering row for expandable/filtered resource view), resetting `page = 1`.
  - Also supports `"All offerings"` mode (`term_id` and `instructor_id` cleared) to view every published resource for the course in one paginated feed.
  - Note: because `GET /api/v1/search` filters by optional `term_id` and `instructor_id` (`app_private.search_resources`), selecting a specific offering with non-null `term_id` and `instructor_id` filters directly to that combination; when an offering has `NULL` `term_id` or `instructor_id` (`"Not sure"`), the UI either queries `course_id` and highlights matching `"Not sure"` items client-side or displays a note if filtering across all resources for the course.
- **Published Resources Feed (`SRCH5`, `SRCH6`, `PER4`)**:
  - Runs an abortable `api.search.searchResources({ course_id: courseId, term_id: selectedTermId || undefined, instructor_id: selectedInstructorId || undefined, type_id: selectedTypeId || undefined, sort, page }, { signal })` whenever filter/sort/page changes.
  - Supports resource type selector (`ResourceType[]`), sort selector (`"relevance" | "newest" | "helpful"`, defaulting to `"newest"` when no keyword query `q` is entered), and `20`/page pagination (`Previous` / `Next` via `pagination.has_more`).
  - Optimistically keeps `is_bookmarked` / `has_voted_helpful` synchronized via `ResourceCard` callbacks.

## DB Tables & Columns Touched
None directly from the browser; consumes Kong-fronted endpoints backed by:
- `public.courses` (`id`, `school_id`, `code`, `normalized_code`, `title`, `is_active`, `created_at`)
- `public.schools` (`id`, `abbreviation`, `name`)
- `public.course_aliases` (`id`, `course_id`, `alias`)
- `public.programme_courses` (`programme_id`, `course_id`) & `public.programmes` (`id`, `name`, `duration_years`, `is_active`)
- `public.course_offerings` (`id`, `course_id`, `term_id`, `instructor_id`, `created_at`)
- `public.terms` (`id`, `season`, `year`) & `public.instructors` (`id`, `name`, `description`)
- `public.resource_types` (`id`, `name`, `is_active`)
- `public.course_follows` (`user_id`, `course_id`, `created_at`)
- `public.resource_search_documents`, `public.resources` (`status = 'published'`), `public.helpful_votes`, `public.bookmarks`.

## Error Handling
- `ApiError` `401 unauthorized` -> `router.replace("/login?next=/courses/" + encodeURIComponent(courseId))`.
- `ApiError` `403 profile_incomplete` -> `router.replace("/onboarding")`; `403 account_suspended` -> `router.replace("/profile?suspended=1")`.
- `ApiError` `404 not_found` on `getCourse(courseId)` -> renders `"Course not found"` card with `<Link href="/courses">Back to Courses</Link>`.
- Malformed `[courseId]` fails `isValidUuid` cleanly without issuing network requests.
- `AbortError` from rapid offering/filter changes is ignored silently; transient search errors render an inline `"Retry"` banner without clearing course header or offerings.
- Failed `followCourse`/`unfollowCourse` rolls back `isFollowing` and shows a dismissible alert banner.

## Config / Env Vars
- None directly (uses `NEXT_PUBLIC_API_URL` via `frontend/src/lib/api/client.ts`).

## Test Notes
- Component tests (`src/app/(app)/courses/[courseId]/page.test.tsx` via Vitest + `@testing-library/react` with mocked `api` and `next/navigation`):
  - Malformed `courseId` (`"not-a-uuid"`) renders invalid/not-found state without calling `api.catalogue.getCourse`.
  - Renders `code`, `title`, `school_abbreviation`, `aliases`, `programmes` (no semester numbers), and groups offerings including `term_id = undefined, instructor_id = undefined` rendered as `"Not sure"`.
  - Clicking an offering chip with `term_id` + `instructor_id` updates `api.search.searchResources` filters and resets `page` to `1`.
  - Clicking `"Follow Course"` / `"Following"` calls `api.notifications.followCourse` / `unfollowCourse` and rolls back on `ApiError`.
  - `getCourse` returning `ApiError(404)` renders the course-not-found state; partial failure on `listCourseFollows` does not block rendering course offerings or resources.
