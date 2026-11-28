# `frontend/src/lib/api/resource.ts`

## Purpose
Typed frontend resource, upload-session, clean-download, and student-interaction API module wrapping the Kong-fronted `services/resource` endpoints on top of `frontend/src/lib/api/client.ts` (`UPL1-8`, `RES1-7`, `MOD5`, `CHK7`, `SEC3`, `SEC5`, `PER4`).

**Architectural & Contradiction Reconciliation**:
- **Consolidation with `frontend/src/lib/api/client.ts`**:
  - In `blueprint/CHECKLIST.md`, `frontend/src/lib/api/client.ts.md`, and `frontend/src/hooks/useResource.ts.md`, resource and upload endpoints live directly on `api.upload.*` and `api.resources.*` (plus `uploadFileToPresignedUrl`) in `frontend/src/lib/api/client.ts`, with DTOs in `frontend/src/lib/api/types.ts`.
  - If `frontend/src/lib/api/resource.ts` is retained as a domain module, it **must** delegate through `apiRequest` / `uploadFileToPresignedUrl` in `client.ts` and expose the exact canonical routes, payloads, and return types below rather than duplicating `fetch` logic.
- **Fixes 6 contradictions from the earlier thin stub**:
  1. **Automatic Supabase Bearer auth & SSR `RequestOptions` (NOT required `jwt: string`)**: Accepts optional `opts?: RequestOptions` (`accessToken`, `signal`, `idempotencyKey`, `cache`, `headers`) so browser callers inject Supabase JWTs automatically via `getAccessToken()` and Server Components inject `opts.accessToken`.
  2. **Canonical `/api/v1` paths & HTTP methods (`services/resource/internal/router/router.go.md`, `client.ts.md`)**:
     - Drafts & authoring: `GET /api/v1/me/upload-quota`, `GET /api/v1/me/resources`, `GET /api/v1/resources/{id}/manage`, `POST /api/v1/resources/drafts`, `PATCH /api/v1/resources/{id}/draft`, `DELETE /api/v1/resources/{id}/draft`, `PATCH /api/v1/resources/{id}/metadata`.
     - Revisions & uploads: `POST /api/v1/resources/{id}/revisions`, `POST /api/v1/resources/{id}/revisions/{revisionId}/upload-urls`, `POST /api/v1/resources/{id}/revisions/{revisionId}/files/{fileId}/complete`, `DELETE /api/v1/resources/{id}/revisions/{revisionId}/files/{fileId}`, `POST /api/v1/resources/{id}/submit`.
     - Published viewing & interactions: `GET /api/v1/resources/{id}`, `GET /api/v1/resources/{id}/related`, `POST /api/v1/resources/{id}/files/{fileId}/download-url`, `GET /api/v1/me/bookmarks`, `PUT`/`DELETE /api/v1/resources/{id}/bookmark`, `PUT`/`DELETE /api/v1/resources/{id}/helpful`, `POST /api/v1/resources/{id}/reports`.
  3. **Single-slot presign + completion + direct quarantine `PUT` (`UPL2`, `UPL4`, `upload.go.md`)**: Replaces batch `getUploadURLs(..., files: UploadURLRequest[])` with `createRevision`, per-slot `createUploadSession` -> `uploadFileToPresignedUrl` -> `completeFileUpload`, and `removeDraftFile`.
  4. **`POST .../download-url` returning `DownloadURLResponse` (`RES2`, `RES3`, `download.go.md`)**: Replaces `getDownloadURL` returning a bare `string` with `createDownloadUrl(resourceId, fileId, input?, opts)` returning `{ download_id, file_id, url, expires_at, disposition }` (supporting `"attachment"` and `"inline"` preview for `pdf`/`jpg`/`png`).
  5. **Idempotent `PUT`/`DELETE` votes & canonical `CreateReportInput` (`interaction.go.md`, `useResource.ts.md`)**: `addBookmark` / `removeBookmark`, `addHelpfulVote` / `removeHelpfulVote` (returning `HelpfulVoteResult`), and `createReport` (`{ category, details? }`, returning `ReportResult { resource_id, reported, auto_hidden }`) match backend DTOs and replace `voteHelpful` / `reportResource(reason, detail)`.
  6. **Canonical `frontend/src/lib/api/types.ts` DTOs**: Uses `ListResponse<T>`, `ContributionDetail`, `ContributionSummary`, `ResourceDetail`, `RelatedResource`, `BookmarkItem`, `UploadQuotaStatus`, etc., superseding deprecated `PaginatedResponse<Resource>` in `frontend/src/lib/types/api.ts`.

## Imports
- `import { apiRequest, uploadFileToPresignedUrl, type RequestOptions } from "@/lib/api/client"`
- `import type * as Types from "@/lib/api/types"`

## Exports
```ts
export { uploadFileToPresignedUrl };

export async function getMyQuota(opts?: RequestOptions): Promise<Types.UploadQuotaStatus>;
export async function listMyContributions(
  params?: Types.PaginationQuery & { status?: Types.ResourceStatus },
  opts?: RequestOptions
): Promise<Types.ListResponse<Types.ContributionSummary>>;
export async function getMyContribution(
  resourceId: string,
  opts?: RequestOptions
): Promise<Types.ContributionDetail>;
export async function createDraft(
  input: Types.CreateDraftInput,
  opts?: RequestOptions
): Promise<Types.ContributionDetail>;
export async function updateDraft(
  resourceId: string,
  input: Types.UpdateDraftInput,
  opts?: RequestOptions
): Promise<Types.ContributionDetail>;
export async function deleteDraft(resourceId: string, opts?: RequestOptions): Promise<void>;
export async function editMetadata(
  resourceId: string,
  input: Types.EditMetadataInput,
  opts?: RequestOptions
): Promise<Types.ContributionDetail>;
export async function createRevision(
  resourceId: string,
  input: Types.CreateRevisionInput,
  opts?: RequestOptions
): Promise<Types.ResourceRevisionView>;
export async function createUploadSession(
  resourceId: string,
  revisionId: string,
  input: Types.CreateUploadSessionInput,
  opts?: RequestOptions
): Promise<Types.UploadSessionResponse>;
export async function completeFileUpload(
  resourceId: string,
  revisionId: string,
  fileId: string,
  opts?: RequestOptions
): Promise<Types.ResourceFileView>;
export async function removeDraftFile(
  resourceId: string,
  revisionId: string,
  fileId: string,
  opts?: RequestOptions
): Promise<void>;
export async function submitResource(
  resourceId: string,
  input: Types.SubmitInput,
  opts?: RequestOptions
): Promise<Types.SubmitResult>;

export async function getResource(
  resourceId: string,
  opts?: RequestOptions
): Promise<Types.ResourceDetail>;
export async function listRelatedResources(
  resourceId: string,
  limit?: number,
  opts?: RequestOptions
): Promise<Types.ItemsResponse<Types.RelatedResource>>;
export async function createDownloadUrl(
  resourceId: string,
  fileId: string,
  input?: Types.DownloadURLInput,
  opts?: RequestOptions
): Promise<Types.DownloadURLResponse>;
export async function addBookmark(
  resourceId: string,
  opts?: RequestOptions
): Promise<Types.BookmarkStatusResponse>;
export async function removeBookmark(resourceId: string, opts?: RequestOptions): Promise<void>;
export async function listMyBookmarks(
  params?: Types.PaginationQuery,
  opts?: RequestOptions
): Promise<Types.ListResponse<Types.BookmarkItem>>;
export async function addHelpfulVote(
  resourceId: string,
  opts?: RequestOptions
): Promise<Types.HelpfulVoteResult>;
export async function removeHelpfulVote(
  resourceId: string,
  opts?: RequestOptions
): Promise<Types.HelpfulVoteResult>;
export async function createReport(
  resourceId: string,
  input: Types.CreateReportInput,
  opts?: RequestOptions
): Promise<Types.ReportResult>;
```

## Connections to Other Files
- Delegates HTTP requests, Supabase Bearer token injection, `X-Request-Id` generation, `Idempotency-Key` header forwarding, base URL resolution, and `ApiError` parsing to `frontend/src/lib/api/client.ts`.
- Imports canonical types from `frontend/src/lib/api/types.ts`.
- Equivalent to `api.upload.*` and `api.resources.*` consumed by `frontend/src/hooks/useResource.ts`, `frontend/src/components/upload/UploadForm.tsx`, `frontend/src/components/resource/PreviewViewer.tsx`, `frontend/src/app/resources/[id]/page.tsx`, `frontend/src/app/contribute/page.tsx`, and `frontend/src/app/dashboard/page.tsx`.
- Calls Kong routes (`infra/kong/kong.yml`) backed by `services/resource/internal/router/router.go` and `services/resource/internal/handler/{upload,resource,interaction}.go`.

## Endpoints / Logic Owned
| Function | Method & Path | Request Body / Query | Response Type |
|---|---|---|---|
| `getMyQuota` | `GET /api/v1/me/upload-quota` | — | `UploadQuotaStatus` (`200`) |
| `listMyContributions` | `GET /api/v1/me/resources` | `?page=&per_page=&status=` | `ListResponse<ContributionSummary>` (`200`) |
| `getMyContribution` | `GET /api/v1/resources/{id}/manage` | — | `ContributionDetail` (`200`) |
| `createDraft` | `POST /api/v1/resources/drafts` | `CreateDraftInput` | `ContributionDetail` (`201`) |
| `updateDraft` | `PATCH /api/v1/resources/{id}/draft` | `UpdateDraftInput` | `ContributionDetail` (`200`) |
| `deleteDraft` | `DELETE /api/v1/resources/{id}/draft` | — | `void` (`204`) |
| `editMetadata` | `PATCH /api/v1/resources/{id}/metadata` | `EditMetadataInput` | `ContributionDetail` (`200`) |
| `createRevision` | `POST /api/v1/resources/{id}/revisions` | `CreateRevisionInput` | `ResourceRevisionView` (`201`) |
| `createUploadSession` | `POST /api/v1/resources/{id}/revisions/{revisionId}/upload-urls` | `CreateUploadSessionInput` | `UploadSessionResponse` (`201`) |
| `completeFileUpload` | `POST /api/v1/resources/{id}/revisions/{revisionId}/files/{fileId}/complete` | — | `ResourceFileView` (`200`) |
| `removeDraftFile` | `DELETE /api/v1/resources/{id}/revisions/{revisionId}/files/{fileId}` | — | `void` (`204`) |
| `submitResource` | `POST /api/v1/resources/{id}/submit` | `SubmitInput` + optional `Idempotency-Key` | `SubmitResult` (`202`) |
| `getResource` | `GET /api/v1/resources/{id}` | — | `ResourceDetail` (`200`) |
| `listRelatedResources` | `GET /api/v1/resources/{id}/related` | `?limit=` | `ItemsResponse<RelatedResource>` (`200`) |
| `createDownloadUrl` | `POST /api/v1/resources/{id}/files/{fileId}/download-url` | `DownloadURLInput` | `DownloadURLResponse` (`201`) |
| `addBookmark` | `PUT /api/v1/resources/{id}/bookmark` | — | `BookmarkStatusResponse` (`200`) |
| `removeBookmark` | `DELETE /api/v1/resources/{id}/bookmark` | — | `void` (`204`) |
| `listMyBookmarks` | `GET /api/v1/me/bookmarks` | `?page=&per_page=` | `ListResponse<BookmarkItem>` (`200`) |
| `addHelpfulVote` | `PUT /api/v1/resources/{id}/helpful` | — | `HelpfulVoteResult` (`200`) |
| `removeHelpfulVote` | `DELETE /api/v1/resources/{id}/helpful` | — | `HelpfulVoteResult` (`200`) |
| `createReport` | `POST /api/v1/resources/{id}/reports` | `CreateReportInput` | `ReportResult` (`201`) |

- **`submitResource`**: passes `idempotencyKey: input.idempotency_key` alongside `body: input` so both header and JSON body carry the idempotency UUID (`app_private.submit_resource`).
- **`createDownloadUrl`**: defaults `body: input ?? { disposition: "attachment" }`.

## DB Tables & Columns Touched
- None directly from browser; endpoints execute via `services/resource` against `public.resources`, `public.resource_revisions`, `public.resource_files`, `public.resource_tags`, `public.tags`, `public.upload_sessions`, `public.upload_daily_usage`, `public.resource_submissions`, `public.file_check_jobs`, `public.catalogue_requests`, `public.bookmarks`, `public.helpful_votes`, `public.resource_reports`, `public.resource_downloads`, `public.audit_log`, `public.event_outbox`, and `public.resource_search_documents`.

## Error Handling
- All backend non-`2xx` responses throw `ApiError` (`client.ts`) with standardized codes:
  - `401 unauthorized`, `403 email_not_verified` / `account_suspended` / `profile_incomplete` / `forbidden`
  - `404 not_found` (unpublished, hidden, or quarantined resource/file)
  - `409 conflict` (duplicate report, conflicting idempotency key, non-draft delete)
  - `422 validation_error` / `catalogue_request_pending` / `upload_missing_object` / `upload_size_mismatch`
  - `429 quota_exceeded` (`15/day` limit) or `429 rate_limited` (`retryAfterSeconds`).
- `AbortSignal` cancellations propagate as `AbortError` cleanly.

## Config / Env Vars
- None directly; inherits `NEXT_PUBLIC_API_URL` and `INTERNAL_API_URL` from `frontend/src/lib/api/client.ts`.

## Test Notes
- Unit tests (`src/lib/api/resource.test.ts` via Vitest with mocked `apiRequest`):
  - `createUploadSession` posts single-slot payload to `/api/v1/resources/{id}/revisions/{revId}/upload-urls`.
  - `submitResource` sends `Idempotency-Key` and `body` to `/api/v1/resources/{id}/submit`.
  - `createDownloadUrl` posts `{ disposition: "inline" }` to `/api/v1/resources/{id}/files/{fileId}/download-url`.
  - `addHelpfulVote` uses `PUT` and `removeHelpfulVote` uses `DELETE`, both returning `HelpfulVoteResult`.
  - `createReport` sends `{ category, details }` to `/api/v1/resources/{id}/reports` and propagates `409` duplicate-report `ApiError`.
