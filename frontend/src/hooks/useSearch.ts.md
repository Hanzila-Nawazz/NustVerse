# `frontend/src/hooks/useSearch.ts`

## Purpose
Client-side React hook managing URL-synchronized search state, debounced typeahead course/instructor suggestions, combined academic/format filtering, sorting, abortable paginated resource search via `@tanstack/react-query`, and error handling (`SRCH1-9`, `PER1`, `PER4`). Bridges `frontend/src/app/(app)/search/page.tsx` (and `SearchBar` / `SearchFilters`) with `frontend/src/lib/api/search.ts` and `frontend/src/lib/api/client.ts`.

**Architectural & Contradiction Reconciliation**:
- **Fixes 6 contradictions from the earlier thin stub**:
  1. **Canonical DTOs (`SearchResultItem`, `SearchSuggestion`, `SearchQueryParams`, `SearchSort`)**: Replaces non-existent `SearchResult`, `Suggestion`, `SearchFilters`, and `SortOption` from deprecated `frontend/src/lib/types/api.ts` with the canonical contracts in `frontend/src/lib/api/types.ts` (`SearchResultItem`, `SearchSuggestion`, `SearchQueryParams`, `SearchSort`, `FileFormat`).
  2. **Lookahead pagination (`hasMore: boolean`, NOT `total: number`, `PER1`)**: `GET /api/v1/search` (`services/moderation-search/internal/handler/search.go`) intentionally omits `total` to avoid costly `COUNT(*)` scans over GIN/trigram candidates (`PER1`) and returns `pagination: { page, per_page: 20, has_more }`. Exposes `hasMore`, `page`, and `perPage` (`20`) instead of `total: number`, and caps `page <= MAX_SEARCH_PAGE` (`500`).
  3. **Canonical filter field (`format`, NOT `file_type`) & filter-only browse (`SRCH6`)**: Supports `school_id`, `programme_id`, `course_id`, `instructor_id`, `type_id`, `term_id`, and `format` (`"pdf" | "docx" | "pptx" | "xlsx" | "jpg" | "png" | "zip"`), allowing empty `query` (`""`) for filter-only browsing.
  4. **Cascading filter clears & pagination reset (`SearchFilters.tsx.md`, `search/page.tsx.md`)**: Updating `school_id` clears dependent `programme_id`, `course_id`, and `instructor_id`; updating `programme_id` clears `course_id`; updating `query`, `filters`, or `sort` resets `page` to `1` and updates URL query parameters via `router.replace(..., { scroll: false })`.
  5. **URL param validation (`UUID_REGEX`)**: Validates UUID params parsed from `useSearchParams()` before calling `/api/v1/search` so malformed share URLs never trigger `400 validation_error` responses.
  6. **Suggestion gating (`>= 2` chars, `200ms` debounce) & `AbortSignal` (`SRCH7`)**: Uses `getSuggestions(debouncedQuery, { signal })` and `searchResources(..., { signal })` from `frontend/src/lib/api/search.ts`, gating suggestions to `debouncedQuery.trim().length >= 2` and skipping retries on `4xx` `ApiError` responses.

## Imports
- `"use client"` directive at top of file.
- `import { useCallback, useEffect, useMemo, useState } from "react"`
- `import { usePathname, useRouter, useSearchParams } from "next/navigation"`
- `import { keepPreviousData, useQuery } from "@tanstack/react-query"`
- `import { ApiError } from "@/lib/api/client"`
- `import { getSuggestions, MAX_SEARCH_PAGE, MAX_SEARCH_QUERY_LENGTH, MIN_SUGGESTION_QUERY_LENGTH, searchResources } from "@/lib/api/search"`
- `import type { FileFormat, SearchQueryParams, SearchResultItem, SearchSort, SearchSuggestion } from "@/lib/api/types"`

## Exports
```ts
export type SearchFilterValues = Omit<SearchQueryParams, "q" | "sort" | "page">;

export interface UseSearchReturn {
  query: string;
  setQuery: (q: string) => void;
  submitQuery: (q?: string) => void;
  suggestions: SearchSuggestion[];
  isSuggestionsLoading: boolean;
  selectSuggestion: (suggestion: SearchSuggestion) => void;
  results: SearchResultItem[];
  page: number;
  perPage: number;
  hasMore: boolean;
  setPage: (p: number) => void;
  filters: SearchFilterValues;
  setFilters: (patch: Partial<SearchFilterValues>) => void;
  resetFilters: () => void;
  sort: SearchSort;
  setSort: (s: SearchSort) => void;
  isLoading: boolean;
  isFetching: boolean;
  isError: boolean;
  error: ApiError | Error | null;
  refetch: () => void;
}

export function useSearch(): UseSearchReturn;
```

Internal helpers:
```ts
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const VALID_FORMATS: ReadonlySet<FileFormat> = new Set(["pdf", "docx", "pptx", "xlsx", "jpg", "png", "zip"]);
const VALID_SORTS: ReadonlySet<SearchSort> = new Set(["relevance", "newest", "helpful"]);

function parseUrlSearchState(sp: URLSearchParams): SearchQueryParams;
function buildSearchQueryString(params: SearchQueryParams): string;
function applyCascadingFilterPatch(current: SearchFilterValues, patch: Partial<SearchFilterValues>): SearchFilterValues;
function useDebouncedValue<T>(value: T, delayMs: number): T;
```

## Connections to Other Files
- Consumed by `frontend/src/app/(app)/search/page.tsx` (note: per route-group collision notes in `(app)/search/page.tsx.md`, canonical `frontend/src/app/search/page.tsx` either replaces `(app)/search/page.tsx` or can share this hook).
- Coordinates with `frontend/src/components/search/SearchBar.tsx` (`suggestions`, `selectSuggestion`, `submitQuery`) and `frontend/src/components/search/SearchFilters.tsx` (`filters`, `setFilters`, `resetFilters`).
- Calls `searchResources` and `getSuggestions` in `frontend/src/lib/api/search.ts` (backed by `apiRequest` in `frontend/src/lib/api/client.ts`).
- Imports canonical types from `frontend/src/lib/api/types.ts`.
- Relies on `<QueryProvider>` (`@tanstack/react-query` `QueryClientProvider`) configured in `frontend/src/app/layout.tsx`.
- Requires an enclosing `<Suspense>` boundary in Next.js 15 App Router pages due to `useSearchParams()`.

## Endpoints / Logic Owned
- **URL State Parsing & Sync (`SRCH1`, `SRCH6`, `PER4`)**:
  - Reads initial and subsequent search params from `useSearchParams()`: `q` (trimmed, capped at `200`), UUID filters (`school_id`, `programme_id`, `course_id`, `instructor_id`, `type_id`, `term_id` checked against `UUID_REGEX`), `format` (`VALID_FORMATS`), `sort` (`VALID_SORTS`, default `"relevance"`), and `page` (`1..500`, default `1`).
  - Separates live input `query` (for typing + `200ms` debounced suggestions) from committed URL `q` (updated via `submitQuery` or debounced URL sync) so typing to read typeahead suggestions does not spam `GET /api/v1/search` (`SEC4` 60 req/min/IP search rate limit) unless intended.
  - `setFilters(patch)`: applies cascading clears (`school_id` change clears `programme_id`/`course_id`/`instructor_id`; `programme_id` change clears `course_id`), resets `page = 1`, and updates URL via `router.replace`.
  - `selectSuggestion(suggestion)`: sets `course_id` (if `kind === "course"`) or `instructor_id` (if `kind === "instructor"`), clears `query`, resets `page = 1`, and updates URL.
  - `setSort(s)`: updates `sort` and resets `page = 1`.
  - `setPage(p)`: clamps `p` to `[1, MAX_SEARCH_PAGE]` (`500`) and updates URL.
- **React Query Search (`GET /api/v1/search`)**:
  - Query key: `["search", urlParams]` (covering `q`, `filters`, `sort`, `page`).
  - Query fn: `({ signal }) => searchResources(urlParams, { signal })`.
  - Uses `placeholderData: keepPreviousData` and `staleTime: 30_000`; disables automatic retries on `ApiError` statuses `400`, `401`, `403`, `404`, `422`, `429`.
  - Returns `results: data?.items ?? []`, `perPage: data?.pagination.per_page ?? 20`, `hasMore: data?.pagination.has_more ?? false`.
- **React Query Suggestions (`GET /api/v1/search/suggestions`, `SRCH7`)**:
  - Debounces `query` by `200ms` (`SUGGESTION_DEBOUNCE_MS`).
  - Query key: `["suggestions", debouncedTrimmedQuery]`.
  - `enabled: debouncedTrimmedQuery.length >= MIN_SUGGESTION_QUERY_LENGTH && debouncedTrimmedQuery.length <= MAX_SEARCH_QUERY_LENGTH` (`2..200` chars).
  - Query fn: `({ signal }) => getSuggestions(debouncedTrimmedQuery, { signal })`.

## DB Tables & Columns Touched
- None directly from browser; triggers Kong-proxied `GET /api/v1/search` and `GET /api/v1/search/suggestions` (`services/moderation-search/internal/handler/search.go` -> `app_private.search_resources` and `app_private.search_suggestions`).

## Error Handling
- React Query cancels stale `AbortSignal` tokens automatically when keys change (`AbortError` is handled natively by React Query and never surfaces as `isError`).
- `ApiError` (`401 unauthorized`, `403 profile_incomplete` / `account_suspended`, `422 validation_error`, `429 rate_limited` with `retryAfterSeconds`) propagates on `error` without blind retries so the page or `AppShell` can redirect or render inline alerts.
- Transient suggestion errors degrade cleanly (`suggestions` falls back to `[]`) without clearing current search results.

## Config / Env Vars
- None directly; inherits `NEXT_PUBLIC_API_URL` via `frontend/src/lib/api/client.ts`.

## Test Notes
- Hook unit tests (`src/hooks/useSearch.test.tsx` via Vitest + `@testing-library/react` `renderHook` with `QueryClientProvider` and mocked `searchResources`, `getSuggestions`, and `next/navigation`):
  - Initializes `filters`, `sort`, and `page` from `useSearchParams`, dropping malformed non-UUID `?course_id=bad` values.
  - Typing `"c"` does not invoke `getSuggestions` after 250ms; typing `"cs"` invokes `getSuggestions("cs", { signal })` once after 200ms.
  - Calling `setFilters({ school_id: newSchoolId })` clears `programme_id`, `course_id`, `instructor_id`, resets `page` to `1`, and calls `router.replace`.
  - Calling `selectSuggestion({ kind: "course", id, label })` sets `course_id`, clears `query`, and resets `page` to `1`.
  - Exposes `hasMore` (`pagination.has_more`) and `results` (`SearchResultItem[]`) from `searchResources`, and does not retry `401`/`403`/`422`/`429` `ApiError` failures.
