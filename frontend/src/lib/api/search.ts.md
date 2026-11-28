# `frontend/src/lib/api/search.ts`

## Purpose
Typed search and typeahead API domain module wrapping the NustVerse search endpoints fronted by Kong Gateway and implemented in `services/moderation-search` (`SRCH1-9`, `ADM5`, `PER1`, `PER4`). Standardizes query parameter serialization, client-side `< 2`-character suggestion gating, `AbortSignal` cancellation, and structured `ApiError` parsing on top of `frontend/src/lib/api/client.ts`.

**Architectural & Contradiction Reconciliation**:
- **Consolidation with `frontend/src/lib/api/client.ts`**: In the canonical `blueprint/CHECKLIST.md` frontend layout, `frontend/src/lib/api/client.ts` exposes `api.search.searchResources`, `api.search.suggest`, and `api.admin.listNoResultQueries` directly. If `frontend/src/lib/api/search.ts` is kept as a dedicated domain module (or imported by `useSearch.ts`), it delegates through `apiRequest` in `client.ts` rather than re-implementing `fetch`, auth headers, or error envelopes.
- **Fixes 6 contradictions from the earlier thin stub**:
  1. **Canonical Kong `/api/v1` paths**: Uses `GET /api/v1/search`, `GET /api/v1/search/suggestions`, and `GET /api/v1/admin/no-result-queries` (`ADM5`) instead of `/api/search`.
  2. **Canonical DTOs & response envelopes (`frontend/src/lib/api/types.ts`)**: Uses `SearchQueryParams`, `ListResponse<SearchResultItem>` (`{ items, pagination: { page, per_page: 20, has_more } }`, omitting `total` per `SearchHandler.Search` / `PER1`), `ItemsResponse<SearchSuggestion>` (`{ kind: "course" | "instructor", id: string, label: string }`), and `ListResponse<NoResultQuerySummary>` — superseding deprecated `SearchRequest`, `PaginatedResponse<SearchResult>`, and `Suggestion` in `frontend/src/lib/types/api.ts`.
  3. **Canonical filter parameter (`format`, NOT `file_type`) & optional `q`**: Serializes `format` (`pdf|docx|pptx|xlsx|jpg|png|zip`) and allows empty/omitted `q` for filter-only browsing (`services/moderation-search/internal/handler/search.go`).
  4. **Automatic Supabase Bearer auth + SSR `RequestOptions`**: Accepts optional `opts?: RequestOptions` (`accessToken`, `signal`, `cache`, `headers`) instead of forcing a required `jwt: string` argument; `apiRequest` attaches `Authorization: Bearer <token>` from `getAccessToken()` automatically in the browser or uses `opts.accessToken` in SSR.
  5. **Client-side `< 2`-char suggestion guard (`SRCH7`)**: `getSuggestions` trims `query` and short-circuits to `[]` without firing an HTTP call when `trimmed.length < 2` (matching `SearchService.Suggest`), and enforces max `200` chars matching `public.search_no_results`.
  6. **Supports `AbortSignal` & `ApiError`**: Passes `opts?.signal` through to `fetch` so rapid typing / filter switches abort stale requests cleanly and structured Go `ErrorResponse` payloads throw `ApiError`.

## Imports
- `import { apiRequest, type RequestOptions } from "@/lib/api/client"`
- `import type { ItemsResponse, ListResponse, NoResultQuerySummary, PaginationQuery, SearchQueryParams, SearchResultItem, SearchSuggestion } from "@/lib/api/types"`

## Exports
```ts
import type { RequestOptions } from "@/lib/api/client";
import type {
  ListResponse,
  NoResultQuerySummary,
  PaginationQuery,
  SearchQueryParams,
  SearchResultItem,
  SearchSuggestion,
} from "@/lib/api/types";

export const MAX_SEARCH_QUERY_LENGTH = 200;
export const MIN_SUGGESTION_QUERY_LENGTH = 2;
export const MAX_SEARCH_PAGE = 500;

export function normalizeSearchParams(params: SearchQueryParams): SearchQueryParams;

export async function searchResources(
  params: SearchQueryParams,
  opts?: RequestOptions
): Promise<ListResponse<SearchResultItem>>;

export async function getSuggestions(
  query: string,
  opts?: RequestOptions
): Promise<SearchSuggestion[]>;

export async function listNoResultQueries(
  params?: PaginationQuery,
  opts?: RequestOptions
): Promise<ListResponse<NoResultQuerySummary>>;
```
*(Note: `search` is NOT retained with the broken `(jwt, SearchRequest) => PaginatedResponse` signature; callers use `searchResources` or `api.search.searchResources` from `frontend/src/lib/api/client.ts`.)*

## Connections to Other Files
- Delegates HTTP transport, `Authorization: Bearer` injection, `X-Request-Id` generation, base URL resolution (`NEXT_PUBLIC_API_URL` / `INTERNAL_API_URL`), and `ErrorResponse` -> `ApiError` translation to `frontend/src/lib/api/client.ts`.
- Imports canonical TypeScript contracts from `frontend/src/lib/api/types.ts`.
- Consumed by `frontend/src/hooks/useSearch.ts`, `frontend/src/components/search/SearchBar.tsx`, `frontend/src/app/search/page.tsx`, and `frontend/src/app/admin/page.tsx` (or equivalently via `api.search` / `api.admin` on `client.ts`).
- Calls Kong routes (`infra/kong/kong.yml`) backed by `services/moderation-search/internal/handler/search.go` (`SearchHandler.Search`, `Suggest`, `ListNoResultQueries`).

## Endpoints / Logic Owned
- **`normalizeSearchParams(params)`**:
  - Trims `params.q` (`slice(0, MAX_SEARCH_QUERY_LENGTH)` if needed or lets server validate `> 200` on explicit submit; omits `q` when empty string so filter-only browse hits `GET /api/v1/search?...` cleanly).
  - Omits `undefined`, `null`, or `""` filter fields (`school_id`, `programme_id`, `course_id`, `instructor_id`, `type_id`, `term_id`, `format`, `sort`).
  - Clamps `page` when present to `>= 1` (`Math.floor`).
- **`searchResources(params, opts)` -> `GET /api/v1/search`**:
  - Calls `apiRequest<ListResponse<SearchResultItem>>("GET", "/api/v1/search", { ...opts, query: normalizeSearchParams(params) })`.
  - Server returns `200 OK` with `{ items: SearchResultItem[], pagination: { page, per_page: 20, has_more } }`.
- **`getSuggestions(query, opts)` -> `GET /api/v1/search/suggestions`**:
  - Trims `query`. If `trimmed.length < MIN_SUGGESTION_QUERY_LENGTH` (`< 2`), returns `[]` immediately without hitting the network (`SRCH7`).
  - Truncates or passes `trimmed.slice(0, MAX_SEARCH_QUERY_LENGTH)` and calls `apiRequest<ItemsResponse<SearchSuggestion>>("GET", "/api/v1/search/suggestions", { ...opts, query: { q: trimmed } })`, returning `res.items ?? []`.
- **`listNoResultQueries(params, opts)` -> `GET /api/v1/admin/no-result-queries` (`ADM5`, `SRCH9`)**:
  - Calls `apiRequest<ListResponse<NoResultQuerySummary>>("GET", "/api/v1/admin/no-result-queries", { ...opts, query: params })` (requires administrator role; returns `pagination.total` and `has_more`).

## DB Tables & Columns Touched
- None directly from browser; endpoints execute against:
  - `app_private.search_resources(...)` & `app_private.search_suggestions(...)` (`20261125000700`, `20261125000800`)
  - `public.resource_search_documents` (`resource_id`, `title`, `course_title`, `document`)
  - `public.search_no_results` (`id`, `query`, `created_at`)
  - `public.resources`, `public.course_offerings`, `public.courses`, `public.schools`, `public.programme_courses`, `public.terms`, `public.instructors`, `public.resource_types`, `public.resource_revisions`, `public.resource_files`, `public.resource_tags`, `public.tags`, `public.profile_directory`, `public.helpful_votes`, `public.bookmarks`, `public.resource_downloads`.

## Error Handling
- `AbortError` from `opts?.signal` (when `SearchBar` or `search/page.tsx` cancels an older query) propagates directly so callers ignore stale cancellations without displaying error banners.
- Backend errors arrive as `ApiError` (`client.ts`):
  - `401 unauthorized` -> session expired; caller redirects to `/login`.
  - `403 profile_incomplete` / `account_suspended` / `forbidden` (non-admin calling `listNoResultQueries`) -> handled via `ApiError.isProfileIncomplete` / `isAccountSuspended` / `isForbidden`.
  - `400` / `422 validation_error` -> invalid UUID filter, invalid `format`/`sort`, `q > 200` chars, or `page > 500`.
  - `429 rate_limited` -> Kong/Redis `60 req/min/IP` search limit (`SEC4`), exposing `retryAfterSeconds`.

## Config / Env Vars
- None directly; inherits `NEXT_PUBLIC_API_URL` (browser) and `INTERNAL_API_URL` (SSR) via `frontend/src/lib/api/client.ts`.

## Test Notes
- Unit tests (`src/lib/api/search.test.ts` via Vitest with mocked `apiRequest` / `fetch`):
  - `searchResources` sends `GET /api/v1/search?course_id=...&format=pdf&sort=helpful&page=2`, omits `undefined` / `""` keys (including empty `q`), and preserves `AbortSignal`.
  - `getSuggestions("a")` and `getSuggestions(" ")` resolve to `[]` without invoking `apiRequest`; `getSuggestions("cs")` requests `/api/v1/search/suggestions?q=cs` and unwraps `items`.
  - `listNoResultQueries({ page: 1, per_page: 20 })` calls `/api/v1/admin/no-result-queries` and propagates `403 forbidden` `ApiError` cleanly.
