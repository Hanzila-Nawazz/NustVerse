# `frontend/src/app/search/page.tsx`

## Purpose
Full-featured academic resource search and filter-only browse page served at `/search` (`SRCH1-9`, `NOTF4`, `PER1`, `PER4`). Synchronizes URL query parameters with `GET /api/v1/search`, provides combined academic catalogue and file-format filters, relevance/newest/helpful sorting, `20`-per-page lookahead pagination (`has_more`), a live `"Follow Course"` toggle (`NOTF4`) when filtering by course, optimistic card state updates, and controlled `<SearchBar />` typeahead integration inside `<AppShell />`.

## Imports
- `"use client"` directive at top of file.
- `import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react"`
- `import Link from "next/link"`
- `import { useRouter, useSearchParams } from "next/navigation"`
- `import { AlertCircle, Bell, BellOff, ChevronLeft, ChevronRight, Filter, Loader2, RotateCcw, SearchX, SlidersHorizontal, X } from "lucide-react"`
- `import { AppShell } from "@/components/layout/AppShell"`
- `import { ResourceCard } from "@/components/resource/ResourceCard"`
- `import { SearchBar } from "@/components/search/SearchBar"`
- `import { api, ApiError } from "@/lib/api/client"`
- `import type { Course, FileFormat, Instructor, Programme, ResourceType, School, SearchQueryParams, SearchResultItem, SearchSort, SearchSuggestion, Term } from "@/lib/api/types"`

## Exports
```tsx
export default function SearchPage(): React.JSX.Element;
```

Internal subcomponents, constants & helpers (wrapped in `<Suspense>` to satisfy Next.js 15 `useSearchParams()` CSR-bailout requirements):
```tsx
function SearchPageContent(): React.JSX.Element;
```
```ts
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const VALID_FORMATS: ReadonlySet<FileFormat> = new Set(["pdf", "docx", "pptx", "xlsx", "jpg", "png", "zip"]);
const VALID_SORTS: ReadonlySet<SearchSort> = new Set(["relevance", "newest", "helpful"]);
const MAX_SEARCH_QUERY_LENGTH = 200;
const MAX_SEARCH_PAGE = 500;

interface SearchFilterCatalog {
  schools: School[];
  programmes: Programme[];
  courses: Course[];
  instructors: Instructor[];
  terms: Term[];
  resourceTypes: ResourceType[];
}

function parseSearchParamsFromUrl(sp: URLSearchParams): SearchQueryParams;
function buildSearchUrl(params: SearchQueryParams): string;
function countActiveFilters(params: SearchQueryParams): number;
```

## Connections to Other Files
- **Layout & shared components**:
  - Wrapped in `<AppShell hideSearchBar={false}>` (`frontend/src/components/layout/AppShell.tsx`).
  - Embeds `<SearchBar />` (`frontend/src/components/search/SearchBar.tsx`) in controlled mode (`value={draftQuery}`, `onChange={setDraftQuery}`, `onQuerySubmit`, `onSuggestionSelect`).
  - Renders `<ResourceCard />` (`frontend/src/components/resource/ResourceCard.tsx`) with `onBookmarkChange` and `onHelpfulChange` callbacks to keep local `items` synchronized without refetching search.
- **API client & types**:
  - Calls `api.search.searchResources(params, { signal })` (`services/moderation-search/internal/handler/search.go`).
  - Calls `api.catalogue.listSchools`, `listProgrammes`, `listCourses`, `listInstructors`, `listTerms`, and `listResourceTypes` (`services/identity-catalogue/internal/handler/catalogue.go`).
  - Calls `api.notifications.listCourseFollows`, `followCourse`, and `unfollowCourse` (`services/moderation-search/internal/handler/notification.go`).
  - Consumes `SearchQueryParams`, `SearchResultItem`, `SearchSort`, `SearchSuggestion`, `FileFormat`, and catalogue types from `frontend/src/lib/api/types.ts`.
- **Navigation targets**:
  - Links to `/contribute` (`frontend/src/app/contribute/page.tsx`) in the empty-results CTA, `/resources/[id]` (`frontend/src/app/resources/[id]/page.tsx`) via `<ResourceCard />`, and `/login`, `/onboarding`, `/profile?suspended=1` on auth/profile redirects.

## Endpoints / Logic Owned
- **API Endpoints Consumed**:
  | Method | Path | Query / Purpose | Response Shape |
  |---|---|---|---|
  | `GET` | `/api/v1/search` | `q`, `school_id`, `programme_id`, `course_id`, `instructor_id`, `type_id`, `term_id`, `format`, `sort`, `page` | `200 OK` -> `ListResponse<SearchResultItem>` (`per_page: 20`, `has_more`, `total` omitted) |
  | `GET` | `/api/v1/catalogue/schools` | `?include_inactive=false` | `200 OK` -> `ItemsResponse<School>` |
  | `GET` | `/api/v1/catalogue/programmes` | `?school_id=<uuid>&include_inactive=false` | `200 OK` -> `ItemsResponse<Programme>` |
  | `GET` | `/api/v1/catalogue/courses` | `?school_id=&programme_id=&per_page=100` | `200 OK` -> `ListResponse<Course>` |
  | `GET` | `/api/v1/catalogue/instructors` | `?school_id=&per_page=100` | `200 OK` -> `ListResponse<Instructor>` |
  | `GET` | `/api/v1/catalogue/terms` | None | `200 OK` -> `ItemsResponse<Term>` |
  | `GET` | `/api/v1/catalogue/resource-types` | `?include_inactive=false` | `200 OK` -> `ItemsResponse<ResourceType>` |
  | `GET` | `/api/v1/me/course-follows` | `?page=1&per_page=100` | `200 OK` -> `ListResponse<CourseFollowItem>` |
  | `PUT` | `/api/v1/courses/{id}/follow` | Follow selected course | `204 No Content` |
  | `DELETE` | `/api/v1/courses/{id}/follow` | Unfollow selected course | `204 No Content` |
- **URL-Synchronized Filter State (`parseSearchParamsFromUrl`, `buildSearchUrl`, `SRCH5`, `SRCH6`, `SRCH7`)**:
  - `parseSearchParamsFromUrl`:
    - Trims `q` and caps at `200` chars (`MAX_SEARCH_QUERY_LENGTH`); omits if empty.
    - Validates `school_id`, `programme_id`, `course_id`, `instructor_id`, `type_id`, `term_id` against `UUID_REGEX` (ignores malformed URL values so tampered URLs never trigger `400` search requests).
    - Validates `format` against `VALID_FORMATS` (`pdf|docx|pptx|xlsx|jpg|png|zip`) and `sort` against `VALID_SORTS` (`relevance|newest|helpful`, default `"relevance"`).
    - Parses integer `page`, clamping `[1, MAX_SEARCH_PAGE]` (default `1`).
  - `buildSearchUrl`: emits canonical relative URL `/search` or `/search?...`, omitting default `page: 1` and `sort: "relevance"` and undefined fields.
  - Every filter change resets `page` to `1` and updates the URL via `router.replace(buildSearchUrl(next), { scroll: false })`.
  - Syncs controlled `draftQuery` state from `params.q ?? ""` on URL change so typing in `<SearchBar />` does not execute full search requests on every keystroke (`PER1`), only on `onQuerySubmit` (`Enter` / button click).
  - Selecting a `SearchSuggestion` (`onSuggestionSelect`):
    - `"course"` -> sets `course_id: suggestion.id`, clears `q`, resets `page: 1`.
    - `"instructor"` -> sets `instructor_id: suggestion.id`, clears `q`, resets `page: 1`.
- **Cascading Catalogue Filter Loading (`CAT1`, `CAT2`)**:
  - Loads static filter options (`schools`, `terms`, `resourceTypes`) once on mount.
  - Whenever `params.school_id` or `params.programme_id` changes, fetches scoped `listProgrammes({ school_id })`, `listCourses({ school_id, programme_id, per_page: 100 })`, and `listInstructors({ school_id, per_page: 100 })` (with `AbortController` cleanup). Changing `school_id` clears dependent `programme_id`, `course_id`, or `instructor_id` if no longer valid under the selected school.
- **Abortable Search Execution & Pagination (`SRCH1-4`, `SRCH8`, `PER1`, `PER4`)**:
  - Creates a fresh `AbortController` per `params` snapshot and aborts any prior in-flight `api.search.searchResources(params, { signal })` request.
  - Supports keyword search (`CS 330`, `CS-330`, `cs330`, aliases, typos) AND filter-only browsing (empty `q` with e.g. `course_id` or `type_id` selected).
  - Renders `20` results per page (`SRCH7`) with Previous (`page > 1`) and Next (`pagination.has_more === true`) buttons (omitting total counts per `SearchHandler.Search` lookahead pagination and `PER1`).
- **Course Follow Toggle (`NOTF4`)**:
  - When `params.course_id` is set, fetches `api.notifications.listCourseFollows({ page: 1, per_page: 100 })` (or checks cached follow state) and renders a `"Follow Course"` / `"Following"` button with `pendingFollow` lock calling `followCourse` / `unfollowCourse`.
- **Active Filter Chips & Empty State**:
  - Renders removable chips for `q` and each active filter using human-readable labels resolved from `catalog` (or fallback label if still loading) plus `"Reset all filters"` (`router.replace("/search")`).
  - When `items.length === 0` without error, renders an empty state encouraging filter adjustment or contributing a resource (`/contribute`).

## DB Tables & Columns Touched
None directly from the browser; consumes:
- `GET /api/v1/search`: `app_private.search_resources(...)`, `public.resource_search_documents` (`resource_id`, `title`, `course_title`, `document`), `public.search_no_results` (`id`, `query`, `created_at`), `public.resources`, `public.course_offerings`, `public.courses`, `public.programme_courses`, `public.terms`, `public.instructors`, `public.resource_types`, `public.resource_files`, `public.helpful_votes`, `public.bookmarks`, `public.resource_downloads`, `public.profile_directory`.
- `GET /api/v1/catalogue/*`: `public.schools`, `public.programmes`, `public.courses`, `public.instructors`, `public.terms`, `public.resource_types`.
- `GET/PUT/DELETE /api/v1/courses/{id}/follow` & `me/course-follows`: `public.course_follows` (`user_id`, `course_id`, `created_at`).

## Error Handling
- Silently ignores `AbortError` when superseded by newer filter/page updates.
- `ApiError` `401 unauthorized` -> `router.replace(\`/login?next=${encodeURIComponent(currentUrl)}\`)`.
- `ApiError` `403 email_not_verified` -> `router.replace("/login?verify=1")`.
- `ApiError` `403 profile_incomplete` -> `router.replace("/onboarding")`.
- `ApiError` `403 account_suspended` -> `router.replace("/profile?suspended=1")`.
- `ApiError` `422 validation_error` -> renders inline validation alert with `"Reset all filters"` CTA.
- `ApiError` `429 rate_limited` -> displays cooldown notice using `err.retryAfterSeconds`.
- Catalogue dropdown fetch failures show a compact sidebar retry banner without blocking keyword search execution.
- Course follow toggle errors revert optimistic UI state and surface a concise inline alert.

## Config / Env Vars
- None directly (uses `NEXT_PUBLIC_API_URL` via `frontend/src/lib/api/client.ts`).

## Test Notes
- Component tests (`src/app/search/page.test.tsx` via Vitest + `@testing-library/react` with mocked `api`, `next/navigation`, and `useSearchParams`):
  - Initial load with `?q=CS-330&sort=helpful&page=2` calls `api.search.searchResources({ q: "CS-330", sort: "helpful", page: 2 }, { signal })` and drops malformed `?school_id=invalid`.
  - Changing `type_id` resets `page` to `1` and calls `router.replace` with updated URL query params.
  - Rapidly changing filters aborts the prior `AbortSignal` without rendering stale results.
  - Pagination enables Next only when `pagination.has_more === true` and Previous only when `page > 1`.
  - Typing in `<SearchBar />` does not call `searchResources` until `onQuerySubmit`, while `onSuggestionSelect` (`course`) sets `course_id` and clears `q`.
  - Active `course_id` displays `"Follow Course"` / `"Following"` toggle and invokes `api.notifications.followCourse` / `unfollowCourse`.
  - `onBookmarkChange` / `onHelpfulChange` from `<ResourceCard />` updates card counts in-place without triggering a new search request.
