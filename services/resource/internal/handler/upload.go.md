# `services/resource/internal/handler/upload.go`

## Purpose
Exposes HTTP JSON handlers for the complete student contribution authoring, draft management, daily upload quota inspection, owner metadata editing, file/link revision creation, quarantine direct-upload presigning, upload verification, and idempotent submission workflow (`UPL1-8`, `CAT3`, `CAT5`, `CHK7`, `SEC5`, `SEC6`, `20261125000300`, `20261125000800`, `20261125001000`, `20261125001100`). Extracts the authenticated `middleware.Actor`, validates Chi `{id}`/`{revisionId}`/`{fileId}` parameters and strict JSON payloads via `httputil`, and delegates domain validation, quarantine cleanup, and PostgreSQL transactions to `service.UploadService`.

**Architectural & Contradiction Reconciliation**:
- **Canonical `UploadHandler` surface (`services/resource/cmd/server/main.go`, `upload_service.go`)**:
  - In `services/resource/cmd/server/main.go`, `UploadHandler` (`handler.NewUploadHandler`) owns all 12 endpoints backed by `*service.UploadService`: quota lookup, contribution listing/detail, draft CRUD, owner metadata edits, revision creation, per-slot upload URL presigning, upload completion verification, draft file removal, and idempotent submission.
  - If the legacy split `DraftHandler` (`services/resource/internal/handler/draft.go`) is mounted alongside `upload.go`, `router.go` avoids registering overlapping draft/metadata routes twice.
- **Fixes 5 contradictions from the earlier thin stub**:
  1. **Canonical `/api/v1` routes & Chi `{id}`/`{revisionId}`/`{fileId}` parameters**: Replaces `/resources/:id/upload-urls`, `/resources/:id/submit`, and `/resources/:id/replacement` with `/api/v1/resources/{id}/revisions`, `/api/v1/resources/{id}/revisions/{revisionId}/upload-urls`, `/api/v1/resources/{id}/revisions/{revisionId}/files/{fileId}/complete`, `/api/v1/resources/{id}/revisions/{revisionId}/files/{fileId}`, `/api/v1/resources/{id}/submit`, plus the 7 draft/quota/metadata routes (`GET /api/v1/me/upload-quota`, `GET /api/v1/me/resources`, `GET /api/v1/resources/{id}/manage`, `POST /api/v1/resources/drafts`, `PATCH /api/v1/resources/{id}/draft`, `DELETE /api/v1/resources/{id}/draft`, `PATCH /api/v1/resources/{id}/metadata`).
  2. **Unified replacement flow via revisions + submit (`20261125000800`, `application-schema.md`)**: There is **no** separate `/replacement` endpoint. Replacing files or a link on a `published`, `changes_requested`, `rejected`, `check_failed`, or `archived` resource calls `CreateRevision` (`POST .../revisions`, leaving the published `current_revision_id` intact while uploading), completes files, and calls `Submit` (`POST .../submit` with `revision_id`), invoking `app_private.submit_resource(actor_id, resource_uuid, request_key, revision_uuid)`.
  3. **Single-slot presign DTO & provider-agnostic response (`upload_service.go`, `storage.go`)**: Replaces batch `{ "files": [{ "filename", "mime_type" }] }` and MinIO-specific response assumptions with `service.CreateUploadSessionInput` (`slot`, `original_name`, `byte_size`, `content_type`) returning `service.UploadSessionResponse` (`session_id`, `file_id`, `revision_id`, `slot`, `upload: { url, method, headers, expires_at }`, `expires_at`) for either MinIO S3 or Azure Blob SAS (`<= 10m` TTL).
  4. **Idempotency key compatibility (`client.ts` + `upload_service.go`)**: `Submit` reads `service.SubmitInput` (`idempotency_key`, optional `revision_id`) from the JSON body and falls back to the `Idempotency-Key` HTTP header if `input.IdempotencyKey == uuid.Nil`, supporting both `UploadForm` body payloads and `apiRequest(..., { idempotencyKey })` callers seamlessly.
  5. **Standardized middleware & error envelopes**: Uses `actorOrUnauthorized` (package-local in `services/resource/internal/handler/resource.go`), `httputil.DecodeJSON`, `httputil.ParseUUIDParam`, `httputil.ParsePagination`, `httputil.WriteJSON`, `httputil.WriteNoContent`, and `httputil.WriteAppError`.

## Imports
- `context`
- `errors`
- `io`
- `net/http`
- `strings`
- `github.com/google/uuid`
- `github.com/nustverse/nustverse/services/pkg/db`
- `github.com/nustverse/nustverse/services/pkg/httputil`
- `github.com/nustverse/nustverse/services/pkg/middleware`
- `github.com/nustverse/nustverse/services/resource/internal/repository`
- `github.com/nustverse/nustverse/services/resource/internal/service`

## Exports
```go
package handler

type UploadServicer interface {
	GetMyQuota(ctx context.Context, actor middleware.Actor) (repository.UploadQuotaStatus, error)
	ListMyContributions(ctx context.Context, actor middleware.Actor, status *string, limit, offset int) ([]repository.ContributionSummary, int64, error)
	GetMyContribution(ctx context.Context, actor middleware.Actor, resourceID uuid.UUID) (repository.ContributionDetail, error)
	CreateDraft(ctx context.Context, actor middleware.Actor, input service.CreateDraftInput) (repository.ContributionDetail, error)
	UpdateDraft(ctx context.Context, actor middleware.Actor, resourceID uuid.UUID, input service.UpdateDraftInput) (repository.ContributionDetail, error)
	DeleteDraft(ctx context.Context, actor middleware.Actor, resourceID uuid.UUID) error
	EditPublishedMetadata(ctx context.Context, actor middleware.Actor, resourceID uuid.UUID, input service.EditMetadataInput) (repository.ContributionDetail, error)
	CreateRevision(ctx context.Context, actor middleware.Actor, resourceID uuid.UUID, input service.CreateRevisionInput) (repository.ResourceRevisionView, error)
	CreateUploadSession(ctx context.Context, actor middleware.Actor, resourceID, revisionID uuid.UUID, input service.CreateUploadSessionInput) (service.UploadSessionResponse, error)
	CompleteFileUpload(ctx context.Context, actor middleware.Actor, resourceID, revisionID, fileID uuid.UUID) (repository.ResourceFileView, error)
	RemoveDraftFile(ctx context.Context, actor middleware.Actor, resourceID, revisionID, fileID uuid.UUID) error
	Submit(ctx context.Context, actor middleware.Actor, resourceID uuid.UUID, input service.SubmitInput) (service.SubmitResult, error)
}

type UploadHandler struct {
	svc UploadServicer
}

func NewUploadHandler(svc UploadServicer) *UploadHandler
func (h *UploadHandler) GetMyQuota(w http.ResponseWriter, r *http.Request)
func (h *UploadHandler) ListMyContributions(w http.ResponseWriter, r *http.Request)
func (h *UploadHandler) GetMyContribution(w http.ResponseWriter, r *http.Request)
func (h *UploadHandler) CreateDraft(w http.ResponseWriter, r *http.Request)
func (h *UploadHandler) UpdateDraft(w http.ResponseWriter, r *http.Request)
func (h *UploadHandler) DeleteDraft(w http.ResponseWriter, r *http.Request)
func (h *UploadHandler) EditMetadata(w http.ResponseWriter, r *http.Request)
func (h *UploadHandler) CreateRevision(w http.ResponseWriter, r *http.Request)
func (h *UploadHandler) CreateUploadSession(w http.ResponseWriter, r *http.Request)
func (h *UploadHandler) CompleteFileUpload(w http.ResponseWriter, r *http.Request)
func (h *UploadHandler) RemoveDraftFile(w http.ResponseWriter, r *http.Request)
func (h *UploadHandler) Submit(w http.ResponseWriter, r *http.Request)
```

Reuses package-local helper from `services/resource/internal/handler/resource.go`:
```go
func actorOrUnauthorized(w http.ResponseWriter, r *http.Request) (middleware.Actor, bool)
```

## Connections to Other Files
- Mounted in `services/resource/internal/router/router.go` under `Authenticate` + `RequireCompleteProfile` + `DefaultIPPolicy`.
- Constructed in `services/resource/cmd/server/main.go`, receiving `*service.UploadService` (`services/resource/internal/service/upload_service.go`).
- Shares package-local `actorOrUnauthorized` with `services/resource/internal/handler/resource.go` and `interaction.go`.
- Uses `httputil.DecodeJSON`, `httputil.ParseUUIDParam`, `httputil.ParsePagination`, `httputil.WriteJSON`, `httputil.WriteNoContent`, `httputil.WriteAppError`, `httputil.ListResponse`, and `httputil.PageMeta` (`services/pkg/httputil/response.go`).
- Consumed by `frontend/src/lib/api/client.ts` (`api.upload.*`), `frontend/src/components/upload/UploadForm.tsx`, `frontend/src/app/contribute/page.tsx`, and `frontend/src/app/dashboard/page.tsx`.
- Routed upstream by Kong (`infra/kong/kong.yml` -> `http://resource:8082`).

## Endpoints / Logic Owned

| Method | Path | Handler | Success Status | Response Shape |
|---|---|---|---|---|
| `GET` | `/api/v1/me/upload-quota` | `GetMyQuota` | `200 OK` | `repository.UploadQuotaStatus` |
| `GET` | `/api/v1/me/resources` | `ListMyContributions` | `200 OK` | `httputil.ListResponse[repository.ContributionSummary]` |
| `GET` | `/api/v1/resources/{id}/manage` | `GetMyContribution` | `200 OK` | `repository.ContributionDetail` |
| `POST` | `/api/v1/resources/drafts` | `CreateDraft` | `201 Created` | `repository.ContributionDetail` |
| `PATCH` | `/api/v1/resources/{id}/draft` | `UpdateDraft` | `200 OK` | `repository.ContributionDetail` |
| `DELETE` | `/api/v1/resources/{id}/draft` | `DeleteDraft` | `204 No Content` | Empty body |
| `PATCH` | `/api/v1/resources/{id}/metadata` | `EditMetadata` | `200 OK` | `repository.ContributionDetail` |
| `POST` | `/api/v1/resources/{id}/revisions` | `CreateRevision` | `201 Created` | `repository.ResourceRevisionView` |
| `POST` | `/api/v1/resources/{id}/revisions/{revisionId}/upload-urls` | `CreateUploadSession` | `201 Created` | `service.UploadSessionResponse` |
| `POST` | `/api/v1/resources/{id}/revisions/{revisionId}/files/{fileId}/complete` | `CompleteFileUpload` | `200 OK` | `repository.ResourceFileView` |
| `DELETE` | `/api/v1/resources/{id}/revisions/{revisionId}/files/{fileId}` | `RemoveDraftFile` | `204 No Content` | Empty body |
| `POST` | `/api/v1/resources/{id}/submit` | `Submit` | `202 Accepted` | `service.SubmitResult` |

- **`GetMyQuota`, `ListMyContributions`, `GetMyContribution`, `CreateDraft`, `UpdateDraft`, `DeleteDraft`, `EditMetadata`**:
  - Match exact contracts defined in `services/resource/internal/service/upload_service.go` and `services/resource/internal/handler/draft.go` (supporting optional `?status=` on `ListMyContributions`, `[]ContributionSummary{}` normalization, optional/partial fields on `CreateDraft`/`UpdateDraft` for `UPL6`, and `app_private.edit_contribution` on `EditMetadata` for `UPL7`).
- **`CreateRevision` (`POST /api/v1/resources/{id}/revisions`, `UPL2`, `UPL3`, `UPL7`)**:
  - Extracts `actor`, parses `{id}` via `httputil.ParseUUIDParam(r, "id")`, and decodes `service.CreateRevisionInput` (`content_kind`: `"files"|"link"`, optional `link_url`, `confirm_sharing_rights`) via `httputil.DecodeJSON(w, r, &input, 16<<10)`.
  - Calls `h.svc.CreateRevision(r.Context(), actor, resourceID, input)` and writes `201 Created` with `repository.ResourceRevisionView`.
- **`CreateUploadSession` (`POST /api/v1/resources/{id}/revisions/{revisionId}/upload-urls`, `UPL2`, `UPL4`, `SEC5`)**:
  - Extracts `actor`, parses `{id}` and `{revisionId}` via `httputil.ParseUUIDParam`, and decodes `service.CreateUploadSessionInput` (`slot` `1..5`, `original_name`, `byte_size` `1..26214400`, optional `content_type`) via `httputil.DecodeJSON(w, r, &input, 16<<10)`.
  - Calls `h.svc.CreateUploadSession(r.Context(), actor, resourceID, revisionID, input)` and writes `201 Created`:
    ```json
    {
      "session_id": "uuid",
      "file_id": "uuid",
      "revision_id": "uuid",
      "slot": 1,
      "upload": {
        "url": "https://storage.example/quarantine/resources/...",
        "method": "PUT",
        "headers": { "Content-Type": "application/pdf", "Content-Length": "1048576" },
        "expires_at": "2026-11-28T12:00:00Z"
      },
      "expires_at": "2026-11-28T12:00:00Z"
    }
    ```
- **`CompleteFileUpload` (`POST /api/v1/resources/{id}/revisions/{revisionId}/files/{fileId}/complete`, `UPL4`)**:
  - Extracts `actor`, parses `{id}`, `{revisionId}`, `{fileId}` via `httputil.ParseUUIDParam`, calls `h.svc.CompleteFileUpload`, and writes `200 OK` with `repository.ResourceFileView`.
- **`RemoveDraftFile` (`DELETE /api/v1/resources/{id}/revisions/{revisionId}/files/{fileId}`, `UPL2`)**:
  - Extracts `actor`, parses `{id}`, `{revisionId}`, `{fileId}`, calls `h.svc.RemoveDraftFile`, and writes `204 No Content`.
- **`Submit` (`POST /api/v1/resources/{id}/submit`, `UPL1`, `UPL6`, `UPL8`)**:
  - Extracts `actor` and `{id}`.
  - Decodes `service.SubmitInput` via `httputil.DecodeJSON(w, r, &input, 16<<10)` (allowing empty body only when `Idempotency-Key` header supplies a valid UUID). If `input.IdempotencyKey == uuid.Nil`, parses `r.Header.Get("Idempotency-Key")` (`400 validation_error` if header is present and malformed).
  - Calls `h.svc.Submit(r.Context(), actor, resourceID, input)` and writes `202 Accepted` with `service.SubmitResult{SubmissionID, Resource}` (idempotent retries return `202` with identical `submission_id`).

## DB Tables & Columns Touched
None directly in handler; delegates via `UploadService` -> `ResourceRepo` (`services/resource/internal/repository/resource_repo.go`) to:
- `public.resources` (`id`, `uploader_id`, `offering_id`, `resource_type_id`, `title`, `description`, `status`, `current_revision_id`, `first_submitted_at`, `pending_since`, `published_at`, `created_at`, `updated_at`)
- `public.resource_tags` (`resource_id`, `tag_id`) and `public.tags` (`id`, `name`, `is_active`)
- `public.resource_revisions` (`id`, `resource_id`, `revision_number`, `content_kind`, `link_url`, `sharing_rights_confirmed_at`, `check_status`, `created_at`)
- `public.resource_files` (`id`, `revision_id`, `slot`, `original_name`, `byte_size`, `storage_provider`, `storage_container`, `object_key`, `storage_state`, `upload_completed_at`, `detected_format`, `sha256`, `antivirus_result`, `check_status`, `extracted_pages`, `duplicate_of_file_id`, `created_at`)
- `public.upload_sessions` (`id`, `file_id`, `requested_by`, `created_at`, `expires_at`, `completed_at`)
- `public.upload_daily_usage` (`user_id`, `upload_date`, `submission_count`), `public.platform_settings` (`daily_upload_limit`, `upload_timezone`)
- `public.resource_submissions` (`id`, `resource_id`, `revision_id`, `submitted_by`, `idempotency_key`, `created_at`)
- `public.file_check_jobs` (`id`, `revision_id`, `state`, `last_error`) and `public.event_outbox` (via `file_check_jobs_outbox` / `resources_outbox` triggers)
- `public.catalogue_requests` (`id`, `resource_id`, `kind`, `proposed_name`, `proposed_code`, `status`, `review_reason`, `resolved_*_id`)
- SQL functions `app_private.submit_resource(uuid, uuid, uuid, uuid)` (`20261125000800`) and `app_private.edit_contribution(uuid, uuid, text, text, uuid[])` (`20261125001000`).

## Error Handling
- Missing `Actor` -> `401 unauthorized`.
- Invalid UUID path params (`{id}`, `{revisionId}`, `{fileId}`), invalid `?page=`/`?per_page=`, or malformed `Idempotency-Key` header -> `400 validation_error`.
- Invalid/unknown JSON, wrong `Content-Type`, or oversized body -> `400`/`415`/`413` via `httputil.DecodeJSON`.
- Service/DB domain failures propagated via `httputil.WriteAppError`:
  - `403 forbidden`: unverified/incomplete/suspended profile (`app_private.is_active_student`) or non-owner.
  - `404 not_found`: missing resource/revision/file or non-owner access.
  - `409 conflict`: occupied file slot, expired upload session, already-submitted revision, deleting non-draft, or conflicting `idempotency_key` reuse across different resources.
  - `422 validation_error`: invalid extension/size (`> 25 MiB`), invalid `slot`, `http(s)` URL error, missing sharing confirmation, `catalogue_request_pending`, `upload_missing_object`, `upload_size_mismatch`, incomplete title/offering/type at submit.
  - `429 quota_exceeded`: `15/day` (`Asia/Karachi`) limit exceeded on first-time resource submission (`UPL8`).
  - `500`/`503`: masked safely (`SEC6`; presigned storage credentials/keys are never logged).

## Config / Env Vars
- None directly in handler (`UPLOAD_URL_TTL` `<= 10m` and `STORAGE_*` are injected into `UploadService` by `services/resource/cmd/server/main.go`).

## Test Notes
- Handler unit tests (`upload_test.go` using `net/http/httptest` and mock `UploadServicer`):
  - All 12 handlers return `401` when `Actor` is missing and `400 validation_error` on malformed `{id}`/`{revisionId}`/`{fileId}` UUIDs.
  - `CreateUploadSession` returns `201 Created` with `UploadSessionResponse`, rejects unknown JSON keys (`400`), and propagates `422` for disallowed extensions or `> 25 MiB` sizes.
  - `CompleteFileUpload` returns `200 OK` on verification and propagates `422 upload_missing_object` / `422 upload_size_mismatch`.
  - `Submit` accepts `idempotency_key` in JSON body OR `Idempotency-Key` header, returns `202 Accepted` with `SubmitResult`, and propagates `422 catalogue_request_pending` and `429 quota_exceeded`.
