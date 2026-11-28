# `services/resource/internal/handler/draft.go`

## Purpose
Exposes HTTP JSON handlers for resource contribution draft authoring, contribution listing, daily upload quota lookup, draft deletion, and owner metadata edits (`UPL1`, `UPL5`, `UPL6`, `UPL7`, `UPL8`, `20261125000300`, `20261125001000`, `20261125001100`). Extracts the authenticated `middleware.Actor`, validates path/query/JSON inputs with strict `httputil` decoding, and delegates persistence, quarantine cleanup, and SQL enforcement to `service.UploadService`.

**Architectural & Contradiction Reconciliation**:
- **Consolidation with `services/resource/internal/handler/upload.go` (`UploadHandler`)**: In the canonical `services/resource/cmd/server/main.go` and `blueprint/CHECKLIST.md`, `UploadHandler` (`handler.NewUploadHandler`) owns the full contribution authoring surface backed by `*service.UploadService`. If `draft.go` is kept as a separate handler file within `package handler` (e.g., splitting draft/metadata routes from `upload-urls`/`submit`), its routes MUST NOT collide with `upload.go` in `services/resource/internal/router/router.go`.
- **Fixes 4 contradictions from the earlier thin stub**:
  1. **Canonical `/api/v1` paths & chi `{id}` parameters**: Replaces `/resources/drafts/:id` and `/resources/:id/contribution` with the canonical routes consumed by `frontend/src/lib/api/client.ts`, `frontend/src/components/upload/UploadForm.tsx`, and `frontend/src/app/contribute/page.tsx`:
     - `GET /api/v1/me/upload-quota` (`GetMyQuota`)
     - `GET /api/v1/me/resources` (`ListMyContributions`)
     - `GET /api/v1/resources/{id}/manage` (`GetMyContribution`, serving `draft` as well as `changes_requested`, `rejected`, `check_failed`, and `published` contributions for the owner)
     - `POST /api/v1/resources/drafts` (`CreateDraft`)
     - `PATCH /api/v1/resources/{id}/draft` (`UpdateDraft`)
     - `DELETE /api/v1/resources/{id}/draft` (`DeleteDraft`)
     - `PATCH /api/v1/resources/{id}/metadata` (`EditMetadata` — calling `app_private.edit_contribution` per `20261125001000`). *(If legacy alias `/resources/{id}/contribution` is needed temporarily, mount it only as an explicit router alias to `EditMetadata`.)*
  2. **Canonical service & DTO types (`upload_service.go`, `resource_repo.go`)**: Uses `service.CreateDraftInput`, `service.UpdateDraftInput`, `service.EditMetadataInput`, `repository.ContributionDetail`, `repository.ContributionSummary`, and `repository.UploadQuotaStatus` instead of the deprecated `model.CreateDraftRequest` / `model.EditContributionRequest` (which incorrectly required `offering_id`, `type_id`, and `title` on draft creation and used tag names instead of `tag_ids` UUIDs).
  3. **Drafts allow incomplete catalogue selections (`UPL6`, `20261125000300`, `20261125001100`)**: `resources` permits `offering_id`, `resource_type_id`, and `title` to be `NULL` while `status = 'draft'` so a student requesting a missing course/instructor/term/type via `POST /api/v1/catalogue/requests` can save a draft first. Title `5..120` chars and non-null offering/type are enforced at submission (`Submit`) and published metadata editing (`EditMetadata`).
  4. **Standardized middleware & envelopes**: Uses `actorOrUnauthorized` (package-local in `services/resource/internal/handler/resource.go`), `middleware.RequireCompleteProfile` in `router.go`, and `httputil.DecodeJSON` / `httputil.WriteJSON` / `httputil.WriteAppError` (`services/pkg/httputil/response.go`) instead of `pkg/response`.

## Imports
- `context`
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

type DraftServicer interface {
	GetMyQuota(ctx context.Context, actor middleware.Actor) (repository.UploadQuotaStatus, error)
	ListMyContributions(ctx context.Context, actor middleware.Actor, status *string, limit, offset int) ([]repository.ContributionSummary, int64, error)
	GetMyContribution(ctx context.Context, actor middleware.Actor, resourceID uuid.UUID) (repository.ContributionDetail, error)
	CreateDraft(ctx context.Context, actor middleware.Actor, input service.CreateDraftInput) (repository.ContributionDetail, error)
	UpdateDraft(ctx context.Context, actor middleware.Actor, resourceID uuid.UUID, input service.UpdateDraftInput) (repository.ContributionDetail, error)
	DeleteDraft(ctx context.Context, actor middleware.Actor, resourceID uuid.UUID) error
	EditPublishedMetadata(ctx context.Context, actor middleware.Actor, resourceID uuid.UUID, input service.EditMetadataInput) (repository.ContributionDetail, error)
}

type DraftHandler struct {
	svc DraftServicer
}

func NewDraftHandler(svc DraftServicer) *DraftHandler
func (h *DraftHandler) GetMyQuota(w http.ResponseWriter, r *http.Request)
func (h *DraftHandler) ListMyContributions(w http.ResponseWriter, r *http.Request)
func (h *DraftHandler) GetMyContribution(w http.ResponseWriter, r *http.Request)
func (h *DraftHandler) CreateDraft(w http.ResponseWriter, r *http.Request)
func (h *DraftHandler) UpdateDraft(w http.ResponseWriter, r *http.Request)
func (h *DraftHandler) DeleteDraft(w http.ResponseWriter, r *http.Request)
func (h *DraftHandler) EditMetadata(w http.ResponseWriter, r *http.Request)
```

Reuses package-local helper from `services/resource/internal/handler/resource.go`:
```go
func actorOrUnauthorized(w http.ResponseWriter, r *http.Request) (middleware.Actor, bool)
```

## Connections to Other Files
- Mounted in `services/resource/internal/router/router.go` under `Authenticate` + `RequireCompleteProfile` + `DefaultIPPolicy` (reconciled with `services/resource/internal/handler/upload.go`).
- Constructed in `services/resource/cmd/server/main.go` (receiving `*service.UploadService`, which implements `DraftServicer`).
- Delegates domain validation, quarantine object cleanup on draft deletion, and transaction calls to `services/resource/internal/service/upload_service.go` (`UploadService`) and `services/resource/internal/repository/resource_repo.go` (`ResourceRepo`).
- Uses `actorOrUnauthorized` (`services/resource/internal/handler/resource.go`) and `middleware.Actor` (`services/pkg/middleware/auth.go`).
- Uses `httputil.DecodeJSON`, `httputil.ParseUUIDParam`, `httputil.ParsePagination`, `httputil.WriteJSON`, `httputil.WriteNoContent`, `httputil.WriteAppError`, `httputil.ListResponse`, and `httputil.PageMeta` (`services/pkg/httputil/response.go`).
- Consumed by `frontend/src/lib/api/client.ts` (`api.upload.getMyQuota`, `listMyContributions`, `getMyContribution`, `createDraft`, `updateDraft`, `deleteDraft`, `editMetadata`), `frontend/src/components/upload/UploadForm.tsx`, and `frontend/src/app/contribute/page.tsx`.
- Routed upstream by Kong (`infra/kong/kong.yml` -> `http://resource:8082`).

## Endpoints / Logic Owned

| Method | Path | Auth / Role | Handler Method | Success Status |
|---|---|---|---|---|
| `GET` | `/api/v1/me/upload-quota` | Active verified student | `GetMyQuota` | `200 OK` |
| `GET` | `/api/v1/me/resources` | Active verified student | `ListMyContributions` | `200 OK` |
| `GET` | `/api/v1/resources/{id}/manage` | Active verified student (owner) | `GetMyContribution` | `200 OK` |
| `POST` | `/api/v1/resources/drafts` | Active verified student | `CreateDraft` | `201 Created` |
| `PATCH` | `/api/v1/resources/{id}/draft` | Active verified student (owner) | `UpdateDraft` | `200 OK` |
| `DELETE` | `/api/v1/resources/{id}/draft` | Active verified student (owner) | `DeleteDraft` | `204 No Content` |
| `PATCH` | `/api/v1/resources/{id}/metadata` | Active verified student (owner) | `EditMetadata` | `200 OK` |

- **`GetMyQuota` (`GET /api/v1/me/upload-quota`, `UPL8`)**:
  - Extracts `actor` via `actorOrUnauthorized` (`401` if absent).
  - Calls `h.svc.GetMyQuota(r.Context(), actor)`.
  - Writes `200 OK` JSON `repository.UploadQuotaStatus`:
    ```json
    { "used_today": 2, "daily_limit": 15, "remaining_today": 13, "timezone": "Asia/Karachi", "upload_date": "2026-11-28" }
    ```
- **`ListMyContributions` (`GET /api/v1/me/resources`, `UPL5`, `PER4`)**:
  - Extracts `actor`.
  - Reads optional `?status=` (`strings.TrimSpace`; passed as `*string` when non-empty for service validation against the 9 SQL `resources.status` values).
  - Parses pagination via `httputil.ParsePagination(r, 20, 100)`.
  - Calls `h.svc.ListMyContributions(r.Context(), actor, statusPtr, perPage, offset)`.
  - Normalizes `nil` slice to `[]repository.ContributionSummary{}`, computes `HasMore: int64(offset)+int64(len(items)) < total`, and writes `200 OK` with `httputil.ListResponse[repository.ContributionSummary]`.
- **`GetMyContribution` (`GET /api/v1/resources/{id}/manage`, `UPL5`, `UPL6`)**:
  - Extracts `actor` and parses `{id}` via `httputil.ParseUUIDParam(r, "id")`.
  - Calls `h.svc.GetMyContribution(r.Context(), actor, resourceID)` and writes `200 OK` with `repository.ContributionDetail` (including `tags`, `current_revision`, `revisions`, `catalogue_requests`, `duplicate_flags`, `last_review_action`, `last_review_reason`).
- **`CreateDraft` (`POST /api/v1/resources/drafts`, `UPL1`, `UPL5`, `UPL6`)**:
  - Extracts `actor` and decodes `service.CreateDraftInput` (`offering_id`, `resource_type_id`, `title`, `description`, `tag_ids`) via `httputil.DecodeJSON(w, r, &input, 32<<10)`.
  - Calls `h.svc.CreateDraft(r.Context(), actor, input)` and writes `201 Created` with `repository.ContributionDetail`.
- **`UpdateDraft` (`PATCH /api/v1/resources/{id}/draft`, `UPL5`, `UPL6`)**:
  - Extracts `actor`, parses `{id}` via `httputil.ParseUUIDParam(r, "id")`, and decodes `service.UpdateDraftInput` via `httputil.DecodeJSON(w, r, &input, 32<<10)`.
  - Calls `h.svc.UpdateDraft(r.Context(), actor, resourceID, input)` and writes `200 OK` with updated `repository.ContributionDetail` (restricted to `draft` and `changes_requested` states; changing `offering_id` on `published` resources is blocked).
- **`DeleteDraft` (`DELETE /api/v1/resources/{id}/draft`, `UPL5`)**:
  - Extracts `actor`, parses `{id}`, calls `h.svc.DeleteDraft(r.Context(), actor, resourceID)` (which deletes the `draft` row and best-effort purges quarantine blobs), and writes `204 No Content` via `httputil.WriteNoContent(w)`.
- **`EditMetadata` (`PATCH /api/v1/resources/{id}/metadata`, `UPL7`, `20261125001000`)**:
  - Extracts `actor`, parses `{id}`, and decodes `service.EditMetadataInput` (`title`, `description`, `tag_ids` — non-nil slice allowed empty `[]` to clear tags) via `httputil.DecodeJSON(w, r, &input, 32<<10)`.
  - Calls `h.svc.EditPublishedMetadata(r.Context(), actor, resourceID, input)` (executing `app_private.edit_contribution`, preserving `current_revision_id` and `published` state while refreshing `public.resource_search_documents`), and writes `200 OK` with updated `repository.ContributionDetail`.

## DB Tables & Columns Touched
None directly in the handler; delegates through `UploadService` -> `ResourceRepo` (`services/resource/internal/repository/resource_repo.go`) to:
- `public.resources` (`id`, `uploader_id`, `offering_id`, `resource_type_id`, `title`, `description`, `status`, `current_revision_id`, `first_submitted_at`, `pending_since`, `published_at`, `created_at`, `updated_at`)
- `public.resource_tags` (`resource_id`, `tag_id`; max 5 enforced by `app_private.limit_resource_tags()`)
- `public.tags` (`id`, `name`, `is_active`)
- `public.resource_revisions` (`id`, `resource_id`, `revision_number`, `content_kind`, `link_url`, `sharing_rights_confirmed_at`, `check_status`, `created_at`)
- `public.resource_files` (`id`, `revision_id`, `slot`, `original_name`, `byte_size`, `storage_provider`, `storage_container`, `object_key`, `storage_state`, `upload_completed_at`, `detected_format`, `sha256`, `antivirus_result`, `check_status`, `extracted_pages`, `duplicate_of_file_id`, `created_at`)
- `public.file_check_jobs` (`revision_id`, `state`, `last_error`)
- `public.resource_duplicate_flags` (`resource_id`, `candidate_resource_id`, `similarity`)
- `public.catalogue_requests` (`id`, `resource_id`, `kind`, `proposed_name`, `proposed_code`, `status`, `resolved_course_id`, `resolved_instructor_id`, `resolved_term_id`, `resolved_resource_type_id`, `reviewed_at`, `review_reason`, `created_at`)
- `public.audit_log` (`entity_type`, `entity_id`, `action`, `reason`, `created_at`)
- `public.upload_daily_usage` (`user_id`, `upload_date`, `submission_count`) and `public.platform_settings` (`daily_upload_limit`, `upload_timezone`)
- SQL function `app_private.edit_contribution(uuid, uuid, text, text, uuid[])` (`20261125001000`).

## Error Handling
- Missing `Actor` in context -> `401 unauthorized` (`actorOrUnauthorized`).
- Invalid `{id}` path UUID or malformed `?page=`/`?per_page=` -> `400 validation_error` via `httputil.WriteAppError`.
- Malformed JSON, unknown fields, missing `application/json` `Content-Type`, or body `> 32 KiB` -> `400`/`415`/`413` via `httputil.DecodeJSON`.
- Service/DB domain failures propagated via `httputil.WriteAppError`:
  - `403 forbidden`: unverified/incomplete/suspended profile (`app_private.is_active_student`) or non-owner (`uploader_id != actor.UserID`).
  - `404 not_found`: resource does not exist or belongs to another student.
  - `409 conflict`: `DeleteDraft` on a non-`draft` resource, or `UpdateDraft` / `EditMetadata` in an uneditable status (e.g., `processing`, `pending_review`, `hidden`, `archived`).
  - `422 validation_error`: invalid `status` filter, `> 5` tags, inactive/missing tag ID, `title` outside `5..120` runes on `EditMetadata` (or `> 120` on `CreateDraft`/`UpdateDraft`).
  - `500`/`503`: internal/transient DB error masked cleanly (`SEC6`).

## Config / Env Vars
- None directly in handler (`UPLOAD_URL_TTL` and `STORAGE_*` are injected into `UploadService` by `services/resource/cmd/server/main.go`).

## Test Notes
- Handler unit tests (`draft_test.go` using `net/http/httptest` and mock `DraftServicer`):
  - All 7 endpoints return `401` when `Actor` is missing from context.
  - `GetMyContribution`, `UpdateDraft`, `DeleteDraft`, and `EditMetadata` reject `/api/v1/resources/not-a-uuid/...` with `400 validation_error`.
  - `CreateDraft` rejects unknown JSON keys (`400`), non-JSON `Content-Type` (`415`), and payloads `> 32 KiB` (`413`), and returns `201 Created` on empty `{}` or partial draft payloads (`UPL6`).
  - `ListMyContributions` serializes empty slices as `{"items": [], "pagination": {...}}` (never `null`) and forwards optional `?status=changes_requested`.
  - `DeleteDraft` returns `204 No Content` with empty body on success and propagates `409 conflict` when already submitted.
  - `EditMetadata` forwards `title`, `description`, and `tag_ids` and returns `200 OK` without modifying `status: "published"`.
