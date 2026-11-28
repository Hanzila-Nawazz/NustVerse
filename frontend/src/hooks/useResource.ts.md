# `frontend/src/hooks/useResource.ts`

## Purpose
Client-side `@tanstack/react-query` hooks for fetching published resource details, related same-course resources, personal contributions, daily upload quota, saved bookmarks, and executing optimistic bookmark toggles, reversible helpful votes, and duplicate-safe resource reports (`RES1-7`, `UPL5`, `UPL8`, `MOD5`, `PER4`). Bridges interactive components and pages (`resources/[id]/page.tsx`, `dashboard/page.tsx`) with `frontend/src/lib/api/client.ts` and `frontend/src/lib/api/types.ts`.

**Architectural & Contradiction Reconciliation**:
- **Fixes 5 contradictions from the earlier thin stub**:
  1. **Replaces deprecated `frontend/src/lib/api/resource.ts` & legacy `PaginatedResponse<Resource>`**: Consumes `api.resources.*` and `api.upload.*` from `frontend/src/lib/api/client.ts` and canonical DTOs (`ResourceDetail`, `RelatedResource`, `ContributionSummary`, `BookmarkItem`, `UploadQuotaStatus`, `HelpfulVoteResult`, `CreateReportInput`, `ReportResult`, `ListResponse<T>`) from `frontend/src/lib/api/types.ts` (matching `GET /api/v1/me/resources`, `GET /api/v1/me/bookmarks`, `GET /api/v1/me/upload-quota`, `GET /api/v1/resources/{id}`, and `GET /api/v1/resources/{id}/related`).
  2. **Fixes `useReport` payload & return value (`RES6`, `MOD5`, `interaction.go.md`)**: Replaces `(reason: string, detail?: string) => Promise<void>` with `submit(input: CreateReportInput): Promise<ReportResult>` (`category: ReportCategory`, optional `details <= 500` chars required when `category === "other"`), returning `{ resource_id, reported, auto_hidden }` so callers immediately reflect `status = "hidden"` when the 3rd distinct report triggers auto-hide.
  3. **Fixes `useBookmark` & `useHelpfulVote` optimistic cache reconciliation (`RES4`, `RES5`)**: Reads/updates the `resourceKeys.detail(resourceId)` React Query cache (with optional initial fallback options when used outside a cached detail view), toggles `PUT`/`DELETE /api/v1/resources/{id}/bookmark` and `/helpful`, reconciles authoritative server `HelpfulVoteResult.helpful_count`, rolls back on error, and invalidates `resourceKeys.bookmarksRoot` cleanly.
  4. **UUID param gating & `4xx` retry suppression (`layout.tsx.md`, `useSearch.ts.md`)**: Validates `resourceId` with `UUID_REGEX` before enabling queries so malformed route IDs do not fire `400 validation_error` calls, passes React Query's `AbortSignal`, and skips automatic retries on `400`, `401`, `403`, `404`, `409`, `422`, and `429` `ApiError` responses.
  5. **Adds `useRelatedResources` & `useUploadQuota` and exports `resourceKeys`**: Standardizes query invalidation across `/resources/[id]`, `/dashboard`, and `/contribute`.

## Imports
- `"use client"` directive at top of file.
- `import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query"`
- `import { api, ApiError } from "@/lib/api/client"`
- `import type { BookmarkItem, BookmarkStatusResponse, ContributionSummary, CreateReportInput, HelpfulVoteResult, ListResponse, RelatedResource, ReportResult, ResourceDetail, ResourceStatus, UploadQuotaStatus } from "@/lib/api/types"`

## Exports
```ts
export const resourceKeys: {
  all: readonly ["resources"];
  detail: (resourceId: string) => readonly ["resources", "detail", string];
  related: (resourceId: string, limit: number) => readonly ["resources", "related", string, number];
  myUploadsRoot: readonly ["resources", "my-uploads"];
  myUploads: (page: number, perPage: number, status?: ResourceStatus) => readonly ["resources", "my-uploads", number, number, ResourceStatus | undefined];
  myQuota: readonly ["resources", "my-quota"];
  bookmarksRoot: readonly ["resources", "bookmarks"];
  bookmarks: (page: number, perPage: number) => readonly ["resources", "bookmarks", number, number];
};

export interface UseResourceResult {
  data: ResourceDetail | undefined;
  isLoading: boolean;
  isFetching: boolean;
  isError: boolean;
  error: ApiError | Error | null;
  refetch: () => void;
}

export interface UseBookmarkOptions {
  initialBookmarked?: boolean;
}

export interface UseHelpfulVoteOptions {
  initialHasVoted?: boolean;
  initialCount?: number;
}

export function useResource(resourceId: string): UseResourceResult;

export function useRelatedResources(
  resourceId: string,
  limit?: number
): {
  items: RelatedResource[];
  isLoading: boolean;
  isError: boolean;
  error: ApiError | Error | null;
};

export function useMyUploads(
  page?: number,
  perPage?: number,
  status?: ResourceStatus
): {
  data: ListResponse<ContributionSummary> | undefined;
  isLoading: boolean;
  isFetching: boolean;
  isError: boolean;
  error: ApiError | Error | null;
  refetch: () => void;
};

export function useUploadQuota(): {
  data: UploadQuotaStatus | undefined;
  isLoading: boolean;
  isError: boolean;
  error: ApiError | Error | null;
  refetch: () => void;
};

export function useBookmarks(
  page?: number,
  perPage?: number
): {
  data: ListResponse<BookmarkItem> | undefined;
  isLoading: boolean;
  isFetching: boolean;
  isError: boolean;
  error: ApiError | Error | null;
  refetch: () => void;
};

export function useBookmark(
  resourceId: string,
  options?: UseBookmarkOptions
): {
  toggle: () => Promise<void>;
  isBookmarked: boolean;
  isPending: boolean;
  error: ApiError | Error | null;
};

export function useHelpfulVote(
  resourceId: string,
  options?: UseHelpfulVoteOptions
): {
  toggle: () => Promise<HelpfulVoteResult | undefined>;
  hasVoted: boolean;
  helpfulCount: number;
  isPending: boolean;
  error: ApiError | Error | null;
};

export function useReport(resourceId: string): {
  submit: (input: CreateReportInput) => Promise<ReportResult>;
  isPending: boolean;
  error: ApiError | Error | null;
  reset: () => void;
};
```

Internal constants & helpers:
```ts
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const NON_RETRYABLE_STATUSES = new Set([400, 401, 403, 404, 409, 422, 429]);

function shouldRetryApiError(failureCount: number, error: unknown): boolean;
```

## Connections to Other Files
- Consumes `api.resources.*`, `api.upload.*`, and `ApiError` from `frontend/src/lib/api/client.ts` (backed by Kong routes to `services/resource/internal/handler/{resource,upload,interaction}.go`).
- Imports canonical contracts from `frontend/src/lib/api/types.ts`.
- Relies on `<QueryProvider>` (`@tanstack/react-query`) mounted in `frontend/src/app/layout.tsx` (`PER4`, shared `staleTime: 30_000` defaults).
- Available to `frontend/src/app/resources/[id]/page.tsx` (and `(app)/resources/[resourceId]/page.tsx`), `frontend/src/app/dashboard/page.tsx`, `frontend/src/components/resource/ResourceCard.tsx`, and `frontend/src/app/contribute/page.tsx`.
- Replaces deprecated `frontend/src/lib/api/resource.ts` and `frontend/src/lib/types/api.ts`.

## Endpoints / Logic Owned
- **Queries**:
  - `useResource(resourceId)`: calls `api.resources.getDetail(resourceId, { signal })` (`GET /api/v1/resources/{id}`), enabled only when `UUID_REGEX.test(resourceId)`.
  - `useRelatedResources(resourceId, limit = 6)`: calls `api.resources.listRelated(resourceId, limit, { signal })` (`GET /api/v1/resources/{id}/related`), enabled only when `UUID_REGEX.test(resourceId)`, returning `data?.items ?? []`.
  - `useMyUploads(page = 1, perPage = 20, status)`: calls `api.upload.listMyContributions({ page, per_page: perPage, status }, { signal })` (`GET /api/v1/me/resources`) with `placeholderData: keepPreviousData`.
  - `useUploadQuota()`: calls `api.upload.getMyQuota({ signal })` (`GET /api/v1/me/upload-quota`) exposing `used_today`, `daily_limit` (`15`), `remaining_today`, and `timezone` (`Asia/Karachi`).
  - `useBookmarks(page = 1, perPage = 20)`: calls `api.resources.listMyBookmarks({ page, per_page: perPage }, { signal })` (`GET /api/v1/me/bookmarks`) with `placeholderData: keepPreviousData`.
- **Optimistic Mutations (`RES4`, `RES5`, `RES6`, `MOD5`)**:
  - `useBookmark(resourceId, options)`:
    - Derives `isBookmarked` from cached `ResourceDetail.is_bookmarked` when present, falling back to `options?.initialBookmarked ?? false`.
    - `onMutate`: cancels `resourceKeys.detail(resourceId)`, snapshots previous `ResourceDetail`, and optimistically flips `is_bookmarked` and adjusts `bookmark_count` (`+1`/`-1`, clamped `>= 0`).
    - `mutationFn`: calls `next ? api.resources.addBookmark(resourceId) : api.resources.removeBookmark(resourceId)` (`PUT`/`DELETE /api/v1/resources/{id}/bookmark`).
    - `onError`: restores snapshot; `onSettled`: invalidates `resourceKeys.detail(resourceId)` and `resourceKeys.bookmarksRoot`.
  - `useHelpfulVote(resourceId, options)`:
    - Derives `hasVoted` and `helpfulCount` from cached `ResourceDetail` when present, falling back to `options?.initialHasVoted ?? false` / `options?.initialCount ?? 0`.
    - `onMutate`: snapshots and optimistically flips `has_voted_helpful` + `helpful_count`.
    - `mutationFn`: calls `next ? api.resources.addHelpfulVote(resourceId) : api.resources.removeHelpfulVote(resourceId)` (`PUT`/`DELETE /api/v1/resources/{id}/helpful`) returning `HelpfulVoteResult`.
    - `onSuccess`: patches cached `ResourceDetail` with authoritative `result.has_voted_helpful` and `result.helpful_count`; `onError`: restores snapshot.
  - `useReport(resourceId)`:
    - Validates `input.category === "other"` requires non-empty trimmed `details` (`<= 500` chars) before calling `api.resources.createReport(resourceId, input)` (`POST /api/v1/resources/{id}/reports`).
    - On `201 Created` `ReportResult`: updates cached `ResourceDetail` setting `has_reported = true` and, when `result.auto_hidden === true`, updates `status = "hidden"` and invalidates `resourceKeys.detail(resourceId)`.

## DB Tables & Columns Touched
- None directly from browser; consumes Kong-fronted `services/resource` endpoints backed by:
  - `public.resources`, `public.resource_revisions`, `public.resource_files`, `public.resource_tags`, `public.tags`, `public.profile_directory`, `public.resource_downloads`
  - `public.upload_daily_usage` (`user_id`, `upload_date`, `submission_count`), `public.platform_settings` (`daily_upload_limit`, `upload_timezone`, `report_hide_threshold`)
  - `public.bookmarks` (`user_id`, `resource_id`, `created_at`)
  - `public.helpful_votes` (`user_id`, `resource_id`, `created_at`)
  - `public.resource_reports` (`user_id`, `resource_id`, `reason`, `created_at`) and `public.audit_log` (auto-hide).

## Error Handling
- `shouldRetryApiError`: avoids retrying `400`, `401`, `403`, `404`, `409`, `422`, or `429` `ApiError` responses; allows up to `1` retry for transient `5xx`/network failures.
- `useBookmark` and `useHelpfulVote` guard against concurrent duplicate triggers while `isPending` is true (or rely on React Query's mutation state) and always restore optimistic snapshots on failure.
- `useReport` handles `409 conflict` (already reported) by updating `has_reported = true` in cached `ResourceDetail` while exposing `error` so UI components render inline feedback (`RES6`).
- `401 unauthorized`, `403 profile_incomplete`, `403 account_suspended`, and `429 rate_limited` `ApiError`s propagate cleanly to caller components.

## Config / Env Vars
- None directly; inherits `NEXT_PUBLIC_API_URL` via `frontend/src/lib/api/client.ts`.

## Test Notes
- Hook unit tests (`src/hooks/useResource.test.tsx` via Vitest + `@testing-library/react` `renderHook` wrapped in `QueryClientProvider` with mocked `api.resources` and `api.upload`):
  - `useResource("bad-id")` stays idle (`isLoading: false`) and never invokes `api.resources.getDetail`.
  - `useMyUploads(1)` and `useBookmarks(1)` invoke `api.upload.listMyContributions` and `api.resources.listMyBookmarks` and return `ListResponse` shapes (`items`, `pagination.has_more`).
  - `useBookmark` optimistically flips `ResourceDetail.is_bookmarked` / `bookmark_count`, invalidates `resourceKeys.bookmarksRoot`, and rolls back when `addBookmark` rejects with `ApiError(500)`.
  - `useHelpfulVote` reconciles server-returned `HelpfulVoteResult.helpful_count` on `200 OK` and rolls back on failure.
  - `useReport` rejects `"other"` with blank details before API call, sends `{ category, details }`, returns `{ auto_hidden: true }`, and marks cached `ResourceDetail.status = "hidden"`.
