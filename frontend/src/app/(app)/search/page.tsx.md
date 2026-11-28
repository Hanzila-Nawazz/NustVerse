# `frontend/src/app/(app)/search/page.tsx`

## Purpose
Full-page search interface served at `/search` (`SRCH1`–`9`, `PER1`, `PER4`, `SEC6`). Allows verified, complete-profile students to search the published resource catalogue with weighted full-text and trigram fallback matching, combined filters, sorting, and pagination. The first page is server-rendered from URL search params for shareable/bookmarkable search URLs; subsequent filter, sort, and page changes are client-side via the `useSearch` hook.

**Route-group collision note**: `frontend/src/app/(app)/search/page.tsx` and `frontend/src/app/search/page.tsx` both resolve to `/search` in Next.js App Router and **cannot coexist** in the same build. Per the CHECKLIST, `frontend/src/app/search/page.tsx` is the canonical file. If only the `(app)` route-group layout is used, this file is the sole `/search` page and `frontend/src/app/search/page.tsx` must not exist.

## Imports
```ts
"use client"
import { Suspense } from "react"
import { useSearchParams } from "next/navigation"
import { Search, SlidersHorizontal, Loader2 } from "lucide-react"
import { AppShell } from "@/components/layout/AppShell"
import { SearchBar } from "@/components/search/SearchBar"
import { SearchFilters } from "@/components/search/SearchFilters"
import { ResourceCard } from "@/components/resource/ResourceCard"
import { useSearch } from "@/hooks/useSearch"
import { api } from "@/lib/api/client"
import type {
  Campus,
  Course,
  Instructor,
  Programme,
  ResourceType,
  SearchResultItem,
  Term,
} from "@/lib/api/types"
```

## Exports
```tsx
export default function SearchPage(): React.JSX.Element;
```

Internal subcomponent (wraps `useSearchParams()` for Next.js 15 `<Suspense>` boundary):
```tsx
function SearchPageContent(): React.JSX.Element;
```

## Connections to Other Files
- Wrapped in `<AppShell>` from `frontend/src/components/layout/AppShell.tsx`.
- Embeds `<SearchBar>` from `frontend/src/components/search/SearchBar.tsx` (typeahead suggestions, debounced, min 2 chars via `getSuggestions` / `api.search.suggest`).
- Embeds `<SearchFilters>` from `frontend/src/components/search/SearchFilters.tsx` (school / programme / course / instructor / type / term / format selects).
- Renders results as `<ResourceCard>` components from `frontend/src/components/resource/ResourceCard.tsx`.
- State managed by `useSearch` hook from `frontend/src/hooks/useSearch.ts`, which uses `@tanstack/react-query` with query key `['search', query, filters, sort, page]`.
- API calls go through `api.search.searchResources` (via `frontend/src/lib/api/client.ts`) routed through Kong (`infra/kong/kong.yml`) to `services/moderation-search/internal/handler/search.go`.
- Filter dropdown data loaded from `api.catalogue.listSchools`, `api.catalogue.listProgrammes`, `api.catalogue.listCourses`, `api.catalogue.listInstructors`, `api.catalogue.listTerms`, `api.catalogue.listResourceTypes` (also via `frontend/src/lib/api/client.ts` → `services/identity-catalogue`).
- Protected at the edge by `frontend/src/middleware.ts` (requires verified, complete, non-suspended session; redirects to `/login?next=/search` otherwise).

## Endpoints / Logic Owned

### URL State (`SRCH1`, `PER4`)
Search state is reflected in and initialized from URL search params so search URLs are shareable:
| Param | Type | Notes |
|---|---|---|
| `q` | `string` | raw query text, max 200 chars |
| `school_id` | UUID | school filter |
| `programme_id` | UUID | programme filter |
| `course_id` | UUID | course filter |
| `instructor_id` | UUID | instructor filter |
| `type_id` | UUID | resource type filter |
| `term_id` | UUID | term filter |
| `format` | `pdf\|docx\|pptx\|xlsx\|jpg\|png\|zip` | file format filter |
| `sort` | `relevance\|newest\|helpful` | default `relevance` |
| `page` | integer ≥ 1 | default 1 |

`useSearchParams()` is wrapped in `<Suspense>` so the page builds cleanly in Next.js 15 without synchronous read errors.

### Search Execution (`SRCH1`–`SRCH6`, `PER1`)
- `useSearch` hook fires `api.search.searchResources({ q, school_id, programme_id, course_id, instructor_id, type_id, term_id, format, sort, page })` via React Query.
- Passes `AbortSignal` from React Query so stale requests (rapid typing or filter switching) are cancelled before they complete (`AbortError` swallowed silently).
- Result page size is always 20 (`per_page` fixed server-side per `app_private.search_resources`).
- If fewer than 5 FTS hits, the backend falls back to trigram similarity on `resource_search_documents.title` and `.course_title`; the frontend renders the results identically (`SRCH5`).

### Typeahead Suggestions (`SRCH7`)
- `SearchBar` calls `api.search.suggest(q)` only when `q.length >= 2`, debounced 200 ms.
- Suggestions are `SearchSuggestion[]` with `{ kind: "course" | "instructor", id, label }`. Clicking a suggestion sets `course_id` or `instructor_id` filter and clears `q`.

### No-Result Logging (`SRCH9`)
- When the response `items` array is empty and `q` is non-empty, the backend optionally logs the query to `public.search_no_results` (controlled by `SEARCH_LOG_NO_RESULTS` env var on moderation-search service). The frontend renders a "No results found" state with suggestions to broaden filters; it does not call the backend for this.

### Filter Panel (`SRCH6`)
`<SearchFilters>` renders cascading selects with data loaded once on mount (stale-time 5 min via React Query):
- **School** → filters `programme_id`, `course_id`, `instructor_id` downstream.
- **Programme** → filters `course_id` to only courses in that programme.
- **Course**, **Instructor**, **Resource Type**, **Term**, **File Format** — independent.

Resetting any parent filter clears child filter values.

### Sort Tabs (`SRCH4`)
Three tab buttons: `Relevance` / `Newest` / `Most Helpful` — correspond to `sort=relevance|newest|helpful`. Changing sort resets to `page=1`.

### Pagination (`PER4`)
- `< Previous` / `Next >` buttons; disabled when `page === 1` or `!has_more` (from `ListResponse.pagination.has_more`).
- Page number capped at `MAX_SEARCH_PAGE = 500` client-side.

### Empty / Error States
- Zero results: illustrative icon + "No results for `{q}`" + suggestions to broaden.
- Loading: skeleton cards matching `<ResourceCard>` dimensions.
- API error: inline alert with Retry button (re-triggers `useSearch` refetch).

## DB Tables / Columns Touched
None directly from the browser. All calls go through Kong → `services/moderation-search/internal/handler/search.go` → `app_private.search_resources(...)` and `app_private.search_suggestions(...)` which touch:
- `public.resource_search_documents` (`resource_id`, `title`, `course_title`, `document`)
- `public.resources` (`id`, `status`, `title`, `description`, `offering_id`, `resource_type_id`, `published_at`, `current_revision_id`)
- `public.course_offerings` (`course_id`, `instructor_id`, `term_id`)
- `public.courses` (`id`, `code`, `normalized_code`, `title`, `school_id`)
- `public.schools` (`id`, `name`, `campus_id`)
- `public.programme_courses` (`programme_id`, `course_id`)
- `public.instructors` (`id`, `name`)
- `public.terms` (`id`, `season`, `year`)
- `public.resource_types` (`id`, `name`)
- `public.resource_files` (`revision_id`, `detected_format`, `check_status`, `storage_state`)
- `public.helpful_votes` (count per resource)
- `public.profiles` (`programme_id` for relevance boost)
- `public.search_no_results` (`query`, `created_at`) — written by the backend, not the frontend

## Error Handling
- `ApiError` `401 unauthorized` → `useSearch` propagates; `AppShell` / React Query retry logic redirects to `/login`.
- `ApiError` `403 profile_incomplete` → `AppShell` redirects to `/onboarding`.
- `ApiError` `403 account_suspended` → `AppShell` shows suspension banner.
- `ApiError` `422 validation_error` (invalid UUID filter, bad format/sort, `q > 200` chars, `page > 500`) → inline validation alert.
- `ApiError` `429 rate_limited` → banner showing `retryAfterSeconds` from `Retry-After` header.
- Network / `AbortError` from debounced typeahead cancellation → swallowed silently by `useSearch`.

## Config / Env Vars
- None directly. Relies on `NEXT_PUBLIC_API_URL` via `frontend/src/lib/api/client.ts`.

## Test Notes
Component tests (`src/app/(app)/search/page.test.tsx` via Vitest + `@testing-library/react` with mocked `api`, `useSearch`, and `next/navigation`):
- Renders `SearchBar`, filter selects, sort tabs, and paginated `ResourceCard` list.
- Initializes `query`, `filters`, and `page` from `useSearchParams` on first render.
- Changing sort tab resets `page` to 1.
- Clicking `Next >` increments page; `< Previous` is disabled at page 1 and when `!has_more`.
- Empty `items` array with non-empty `q` renders the no-results state; loading state renders skeleton cards.
- `AbortError` during rapid filter change does not render an error banner.
- `429` response renders rate-limit banner with `retryAfterSeconds` hint.
