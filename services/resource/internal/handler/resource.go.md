# `services/resource/internal/handler/resource.go`

## Purpose
Exposes canonical HTTP JSON handlers for viewing published resource details, discovering related same-course resources, and generating short-lived (`<= 5 min`) clean-bucket presigned download or inline preview URLs (`RES1-3`, `RES7`, `CHK7`, `SEC5`, `SEC6`, `20261125000300`, `20261125000500`). Parses Chi UUID path and query parameters, enforces authenticated active-student context, normalizes JSON arrays, and delegates business logic and presigning to `service.ResourceService`. Also defines package-local `actorOrUnauthorized` and `parseOptionalLimitQuery` helpers shared across `services/resource/internal/handler/`.

**Architectural & Contradiction Reconciliation**:
- **Canonical handler vs legacy `download.go` (`router.go.md`, `cmd/server/main.go.md`, `download.go.md`)**: `ResourceHandler` is the canonical owner of `POST /api/v1/resources/{id}/files/{fileId}/download-url` alongside `GET /api/v1/resources/{id}` and `GET /api/v1/resources/{id}/related`. If `services/resource/internal/handler/download.go` is also kept in `package handler`, `services/resource/internal/router/router.go` avoids double-registering the download-url route.
- **Quarantine & clean-bucket invariant (`CHK7`, `SEC5`, `20261125000500`)**: `ResourceDetail.Files` strips internal `storage_provider`, `storage_container`, and `object_key` (`json:"-"`), hides unpublished/quarantined files from ordinary students (`404 not_found`), and `CreateDownloadURL` strictly requires `r.status = 'published'`, `f.revision_id = r.current_revision_id`, `f.storage_state = 'clean'`, and `f.check_status = 'passed'` via `app_private.require_downloadable_file()`.

## Imports
- `context`
- `errors`
- `io`
- `net/http`
- `strconv`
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

type ResourceServicer interface {
	GetResource(ctx context.Context, actor middleware.Actor, resourceID uuid.UUID) (repository.ResourceDetail, error)
	ListRelated(ctx context.Context, actor middleware.Actor, resourceID uuid.UUID, limit int) ([]repository.RelatedResource, error)
	CreateDownloadURL(ctx context.Context, actor middleware.Actor, resourceID, fileID uuid.UUID, input service.DownloadURLInput) (service.DownloadURLResponse, error)
}

type RelatedResourcesResponse struct {
	Items []repository.RelatedResource `json:"items"`
}

type ResourceHandler struct {
	svc ResourceServicer
}

func NewResourceHandler(svc ResourceServicer) *ResourceHandler
func (h *ResourceHandler) GetResource(w http.ResponseWriter, r *http.Request)
func (h *ResourceHandler) ListRelated(w http.ResponseWriter, r *http.Request)
func (h *ResourceHandler) CreateDownloadURL(w http.ResponseWriter, r *http.Request)
```

Package-local helpers (shared across `package handler` in `services/resource/internal/handler/{resource,upload,interaction,draft,download}.go`):
```go
func actorOrUnauthorized(w http.ResponseWriter, r *http.Request) (middleware.Actor, bool)
func parseOptionalLimitQuery(r *http.Request, name string, defaultVal int) (int, error)
```

## Connections to Other Files
- Mounted in `services/resource/internal/router/router.go` under `Authenticate` + `RequireCompleteProfile`:
  - `GET /api/v1/resources/{id}` (`DefaultIPPolicy`)
  - `GET /api/v1/resources/{id}/related` (`DefaultIPPolicy`)
  - `POST /api/v1/resources/{id}/files/{fileId}/download-url` (`ActorOrIPPolicy("download_sign", 60, time.Minute)`)
- Constructed in `services/resource/cmd/server/main.go`, receiving `*service.ResourceService` (`services/resource/internal/service/resource_service.go`).
- Returns DTOs (`ResourceDetail`, `RelatedResource`) defined in `services/resource/internal/repository/resource_repo.go` and `DownloadURLResponse` from `services/resource/internal/service/resource_service.go`.
- Uses `middleware.ActorFromContext` (`services/pkg/middleware/auth.go`).
- Uses `httputil` (`DecodeJSON`, `ParseUUIDParam`, `WriteJSON`, `WriteError`, `WriteAppError`) from `services/pkg/httputil/response.go`.
- Shares `actorOrUnauthorized` with `services/resource/internal/handler/upload.go`, `interaction.go`, `draft.go`, and `download.go`.
- Consumed by `frontend/src/lib/api/client.ts` (`api.resources.{getDetail, listRelated, createDownloadUrl}`), `frontend/src/app/resources/[id]/page.tsx`, and `frontend/src/components/resource/PreviewViewer.tsx`.
- Routed upstream by Kong (`infra/kong/kong.yml` -> `http://resource:8082`).

## Endpoints / Logic Owned

| Method | Path | Rate Limit | Handler | Success Status | Response Shape |
|---|---|---|---|---|---|
| `GET` | `/api/v1/resources/{id}` | `DefaultIPPolicy` | `GetResource` | `200 OK` | `repository.ResourceDetail` |
| `GET` | `/api/v1/resources/{id}/related` | `DefaultIPPolicy` | `ListRelated` | `200 OK` | `RelatedResourcesResponse` |
| `POST` | `/api/v1/resources/{id}/files/{fileId}/download-url` | `ActorOrIPPolicy("download_sign", 60/min)` | `CreateDownloadURL` | `201 Created` | `service.DownloadURLResponse` |

- **`GetResource` (`GET /api/v1/resources/{id}`, `RES1`, `RES3`, `SEC7`)**:
  - Extracts `actor` via `actorOrUnauthorized` (`401 unauthorized` if missing).
  - Parses `{id}` path UUID via `httputil.ParseUUIDParam(r, "id")` (`400 validation_error` on invalid UUID).
  - Calls `h.svc.GetResource(r.Context(), actor, resourceID)`.
  - Normalizes `detail.Files == nil` to `[]repository.ResourceFileView{}` and `detail.Tags == nil` to `[]repository.TagRef{}` so JSON always emits `[]` instead of `null`.
  - Writes `200 OK` JSON `repository.ResourceDetail` (includes course/offering/instructor/term metadata, uploader `display_name` + `year_tag`, files/sizes/formats, `helpful_count`, `bookmark_count`, `download_count`, `is_bookmarked`, `has_voted_helpful`, `has_reported`, `is_owner`).
- **`ListRelated` (`GET /api/v1/resources/{id}/related`, `RES7`)**:
  - Extracts `actor` via `actorOrUnauthorized` and parses `{id}` via `httputil.ParseUUIDParam`.
  - Parses optional `?limit=` via `parseOptionalLimitQuery(r, "limit", 6)` (`400 validation_error` on non-numeric strings; `ResourceService.ListRelated` clamps `[1, 12]`).
  - Calls `h.svc.ListRelated(r.Context(), actor, resourceID, limit)`, normalizes `nil` slice to `[]repository.RelatedResource{}`, and writes `200 OK` with `RelatedResourcesResponse{Items: items}`:
    ```json
    {
      "items": [
        {
          "id": "uuid",
          "title": "Midterm Fall 2025 Solved",
          "resource_type_name": "Past Paper",
          "term_season": "Fall",
          "term_year": 2025,
          "instructor_name": "Dr. ...",
          "helpful_count": 18,
          "published_at": "2026-10-12T08:00:00Z"
        }
      ]
    }
    ```
- **`CreateDownloadURL` (`POST /api/v1/resources/{id}/files/{fileId}/download-url`, `RES2`, `RES3`, `CHK7`, `SEC5`)**:
  - Extracts `actor` via `actorOrUnauthorized` and parses `{id}` and `{fileId}` via `httputil.ParseUUIDParam`.
  - Initializes `input := service.DownloadURLInput{Disposition: "attachment"}`.
  - If `r.Body != nil` and `r.ContentLength != 0`: calls `httputil.DecodeJSON(w, r, &input, 16<<10)`, ignoring `errors.Is(err, httputil.ErrEmptyBody)` for chunked requests with an empty body while rejecting malformed JSON, unknown fields, non-JSON `Content-Type`, or bodies `> 16 KiB`.
  - If `strings.TrimSpace(input.Disposition) == ""`, defaults to `"attachment"`.
  - Calls `h.svc.CreateDownloadURL(r.Context(), actor, resourceID, fileID, input)` and writes `201 Created` JSON `service.DownloadURLResponse`:
    ```json
    {
      "download_id": "9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d",
      "file_id": "2c5ea4c0-4067-11e9-8bad-9b1deb4d3b7d",
      "url": "https://storage.example/clean/resources/...?...&X-Amz-Expires=300",
      "expires_at": "2026-11-28T11:45:00Z",
      "disposition": "inline"
    }
    ```
    Note: `ResourceService` restricts `"inline"` preview to `pdf`, `jpg`, and `png` (`RES3`), coercing other allowed formats (`docx`, `pptx`, `xlsx`, `zip`) to `"attachment"`, and signs strictly against `storage.BucketClean` with `TTL <= 5m`.

## DB Tables & Columns Touched
None directly in handler; delegates through `ResourceService` -> `ResourceRepo` / `InteractionRepo` to:
- `public.resources` (`id`, `uploader_id`, `offering_id`, `resource_type_id`, `title`, `description`, `status`, `current_revision_id`, `published_at`, `updated_at`)
- `public.resource_revisions` (`id`, `resource_id`, `content_kind`, `link_url`)
- `public.resource_files` (`id`, `revision_id`, `slot`, `original_name`, `byte_size`, `storage_provider`, `storage_container`, `object_key`, `storage_state`, `detected_format`, `check_status`)
- `public.resource_tags` (`resource_id`, `tag_id`), `public.tags` (`id`, `name`)
- `public.resource_downloads` (`id`, `user_id`, `file_id`, `created_at`, `expires_at`) + trigger `app_private.require_downloadable_file()`
- Read joins: `public.profile_directory`, `public.course_offerings`, `public.courses`, `public.schools`, `public.terms`, `public.instructors`, `public.resource_types`, `public.helpful_votes`, `public.bookmarks`, `public.resource_reports`.

## Error Handling
- Missing `Actor` returns `401 unauthorized` via `actorOrUnauthorized` (`httputil.WriteError`).
- Invalid `{id}` / `{fileId}` path UUIDs or non-numeric `?limit=` return `400 validation_error` via `httputil.WriteAppError`.
- Malformed/oversized JSON, unknown JSON fields, or invalid `Content-Type` on `CreateDownloadURL` return `400`/`413`/`415` via `httputil.DecodeJSON`.
- Service/repository errors propagate via `httputil.WriteAppError`:
  - `403 forbidden` / `email_not_verified` / `account_suspended` / `profile_incomplete`: inactive/unverified/incomplete actor.
  - `404 not_found`: missing, unpublished (`draft`/`hidden`/`rejected`), quarantined/unpassed file, superseded revision file, or `fileId` not owned by `{id}` (`CHK7`).
  - `422 validation_error`: invalid `disposition` (`!= "", "attachment", "inline"`).
  - `429 rate_limited`: enforced by `ActorOrIPPolicy("download_sign", 60, time.Minute)` in `router.go`.
  - `500`/`503`: masked safely (`SEC6`; presigned storage secrets/DSNs never exposed).

## Config / Env Vars
- None directly in handler (`DOWNLOAD_URL_TTL` `<= 5m` and `STORAGE_*` are injected into `ResourceService` in `services/resource/cmd/server/main.go`).

## Test Notes
- Handler unit tests (`resource_test.go`) with mock `ResourceServicer` and `net/http/httptest`:
  - `GetResource` returns `401` when `Actor` is missing, `400` on `/api/v1/resources/not-a-uuid`, `200 OK` with `files: []` and `tags: []` (never `null`) when empty, and propagates `404` for unpublished/missing resources.
  - `ListRelated` rejects `?limit=abc` (`400`), defaults `limit` to `6`, and serializes empty results as `{"items": []}`.
  - `CreateDownloadURL` accepts an empty POST body (defaulting `disposition` to `"attachment"`), accepts `{"disposition":"inline"}`, rejects unknown JSON fields (`400`), rejects invalid `{fileId}` (`400`), returns `201 Created` with `download_id`, `file_id`, `url`, `expires_at`, and `disposition`, and propagates `404` for quarantine/mismatched files and `422` for invalid disposition.
