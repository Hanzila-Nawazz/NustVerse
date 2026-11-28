# `services/resource/internal/handler/download.go`

## Purpose
HTTP handler responsible for issuing short-lived (`<= 5 min`), clean-bucket presigned download and inline-preview URLs for published resource files (`RES2`, `RES3`, `CHK7`, `SEC5`, `20261125000500`). Enforces authenticated active-student context, parses path UUIDs and optional JSON `disposition` (`"attachment"` vs `"inline"`), delegates atomic `public.resource_downloads` audit persistence and provider-agnostic presigning to `service.ResourceService`, and returns standardized `httputil` JSON responses.

**Architectural & Contradiction Reconciliation**:
- **Consolidation with `services/resource/internal/handler/resource.go` and `draft.go`**:
  - In the canonical `services/resource/cmd/server/main.go.md` and `services/resource/internal/handler/resource.go.md`, `ResourceHandler` (`resource.go`) owns `GetResource` (`GET /api/v1/resources/{id}`), `ListRelated` (`GET /api/v1/resources/{id}/related`), and `CreateDownloadURL` (`POST /api/v1/resources/{id}/files/{fileId}/download-url`), while `DraftHandler` / `UploadHandler` (`draft.go` / `upload.go`) owns `ListMyContributions` (`GET /api/v1/me/resources`).
  - If `download.go` is retained as a separate file in `package handler` (`DownloadHandler` focused solely on presigned clean-bucket download/preview URLs, as wired in `services/resource/cmd/main.go.md`), its routes MUST NOT collide with `resource.go` or `draft.go` in `services/resource/internal/router/router.go`.
- **Fixes 5 contradictions from the earlier thin stub**:
  1. **Correct DB table name (`public.resource_downloads`, NOT `download_records`)**: Migration `20261125000500_create_student_interactions.sql` creates `public.resource_downloads` (`id`, `user_id`, `file_id`, `created_at`, `expires_at`) protected by `BEFORE INSERT` trigger `resource_downloads_available` (`app_private.require_downloadable_file()`).
  2. **Canonical route & method (`POST /api/v1/resources/{id}/files/{fileId}/download-url`, `201 Created`)**: Matches `frontend/src/lib/api/client.ts`, `frontend/src/components/resource/PreviewViewer.tsx`, `services/resource/internal/handler/resource.go`, and `services/resource/internal/service/resource_service.go`. Using `POST` prevents browser/CDN prefetching on `GET` from inflating `public.resource_downloads` or minting unrequested signed URLs. *(If a legacy `GET /api/v1/resources/{id}/files/{fileId}/download` alias is temporarily exposed, it must still invoke `CreateDownloadURL` and never bypass `public.resource_downloads`.)*
  3. **Strict published-only & clean-only invariant (`CHK7`, `SEC5`, `20261125000500`)**: `app_private.require_downloadable_file()` strictly rejects downloads whenever `r.status <> 'published'`, `f.revision_id <> r.current_revision_id`, `f.storage_state <> 'clean'`, or `f.check_status <> 'passed'` — even for the resource owner. Owners inspect their unpublished drafts via `GET /api/v1/resources/{id}/manage` (`draft.go`), never via presigned quarantine downloads.
  4. **Storage-provider abstraction (`AGENTS.md`, `services/pkg/storage/storage.go`)**: Handler takes no direct `*minio.Client` or `*storage.Client`; `ResourceService.CreateDownloadURL` delegates to `storage.Client.PresignDownload` so MinIO S3 (local dev) and Azure Blob SAS (AKS) behave identically.
  5. **Standardized middleware, UUID params & error envelopes**: Uses Chi `{id}` / `{fileId}` params (`httputil.ParseUUIDParam`), strict `httputil.DecodeJSON`, `actorOrUnauthorized`, and `httputil.WriteAppError` instead of `:id`/`:fileID` or `pkg/response`.

## Imports
- `context`
- `errors`
- `io`
- `net/http`
- `github.com/google/uuid`
- `github.com/nustverse/nustverse/services/pkg/httputil`
- `github.com/nustverse/nustverse/services/pkg/middleware`
- `github.com/nustverse/nustverse/services/resource/internal/service`

## Exports
```go
package handler

type DownloadServicer interface {
	CreateDownloadURL(ctx context.Context, actor middleware.Actor, resourceID, fileID uuid.UUID, input service.DownloadURLInput) (service.DownloadURLResponse, error)
}

type DownloadHandler struct {
	svc DownloadServicer
}

func NewDownloadHandler(svc DownloadServicer) *DownloadHandler
func (h *DownloadHandler) CreateDownloadURL(w http.ResponseWriter, r *http.Request)
```

Reuses package-local helper from `services/resource/internal/handler/resource.go`:
```go
func actorOrUnauthorized(w http.ResponseWriter, r *http.Request) (middleware.Actor, bool)
```

## Connections to Other Files
- Mounted in `services/resource/internal/router/router.go` under `Authenticate` + `RequireCompleteProfile` + `ActorOrIPPolicy("download_sign", 60, time.Minute, trustProxy)` (when split from `ResourceHandler`; never mounted alongside a duplicate `ResourceHandler.CreateDownloadURL` on the same route).
- Constructed in `services/resource/cmd/server/main.go` (or `cmd/main.go`), receiving `*service.ResourceService` (`services/resource/internal/service/resource_service.go`), which implements `DownloadServicer`.
- Indirectly invokes `InteractionRepo.CreateDownloadRecord` (`services/resource/internal/repository/interaction_repo.go`) and `storage.Client.PresignDownload` (`services/pkg/storage/storage.go`).
- Uses `actorOrUnauthorized` (`services/resource/internal/handler/resource.go`) and `middleware.Actor` (`services/pkg/middleware/auth.go`).
- Uses `httputil.ParseUUIDParam`, `httputil.DecodeJSON`, `httputil.WriteJSON`, and `httputil.WriteAppError` (`services/pkg/httputil/response.go`).
- Consumed by `frontend/src/lib/api/client.ts` (`api.resources.createDownloadUrl`) and `frontend/src/components/resource/PreviewViewer.tsx`.

## Endpoints / Logic Owned
- **`POST /api/v1/resources/{id}/files/{fileId}/download-url` (`CreateDownloadURL`, `RES2`, `RES3`, `CHK7`, `SEC5`)**:
  - **Auth / Guards**: `Authenticate` + `RequireCompleteProfile` + `actorOrUnauthorized` (`401` if actor missing; `403` if email unverified, profile incomplete, or account suspended).
  - **Path Params**: parses `id` (`resourceID`) and `fileId` (`fileID`) via `httputil.ParseUUIDParam` (`400 validation_error` on invalid UUID).
  - **Request Body** (optional JSON, max `16 KiB` via `httputil.DecodeJSON`):
    ```json
    {
      "disposition": "inline"
    }
    ```
    Defaults `input.Disposition` to `"attachment"` when body is empty (`r.Body == nil`, `r.ContentLength == 0`, or `errors.Is(err, io.EOF)`). Validated in `ResourceService`: `"attachment"` or `"inline"` only (`"inline"` is permitted only for `"pdf"`, `"jpg"`, `"png"`, coercing `"docx"`/`"pptx"`/`"xlsx"`/`"zip"` safely back to `"attachment"`).
  - **Execution**: calls `h.svc.CreateDownloadURL(r.Context(), actor, resourceID, fileID, input)` which:
    1. Inserts a `public.resource_downloads` row (`expires_at = now() + ttl`, `ttl <= 5m`).
    2. Verifies `fileRef.ResourceID == resourceID` (`404` if mismatched).
    3. Presigns `BucketClean` read-only URL (`PresignDownload`) with `Content-Disposition` (`inline` or `attachment; filename="..."`) and `X-Content-Type-Options: nosniff`.
  - **Success Response — `201 Created`**:
    ```json
    {
      "download_id": "9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d",
      "file_id": "2c5ea4c0-4067-11e9-8bad-9b1deb4d3b7d",
      "url": "https://storage.example/clean/resources/...?...&X-Amz-Expires=300",
      "expires_at": "2026-11-28T11:45:00Z",
      "disposition": "inline"
    }
    ```

## DB Tables & Columns Touched
None directly in the handler; delegates through `ResourceService` -> `InteractionRepo` to:
- `public.resource_downloads` (`id`, `user_id`, `file_id`, `created_at`, `expires_at` — `CHECK (expires_at > created_at AND expires_at <= created_at + interval '5 minutes')`)
- `public.resource_files` (`id`, `revision_id`, `original_name`, `detected_format`, `byte_size`, `storage_provider`, `storage_container`, `object_key`, `storage_state`, `check_status`)
- `public.resources` (`id`, `status`, `current_revision_id`)
- `public.resource_revisions` (`id`, `resource_id`)
- Trigger function `app_private.require_downloadable_file()` (`20261125000500_create_student_interactions.sql`).

## Error Handling
- Missing `Actor` in context -> `401 unauthorized` (`actorOrUnauthorized`).
- Malformed `{id}` or `{fileId}` UUID -> `400 validation_error` via `httputil.WriteAppError`.
- Malformed JSON, unknown fields, non-JSON `Content-Type` on non-empty body, or body `> 16 KiB` -> `400`/`415`/`413` via `httputil.DecodeJSON`.
- Service/DB domain failures propagated via `httputil.WriteAppError`:
  - `403 forbidden`: unverified/incomplete/suspended profile (`app_private.is_active_student`).
  - `404 not_found`: resource does not exist, resource is not `'published'`, file is in `'quarantine'`/`'deleted'`/`'failed'` state, file belongs to a superseded revision, or `fileId` does not belong to `{id}`.
  - `422 validation_error`: invalid `disposition` (anything other than `""`, `"attachment"`, `"inline"`).
  - `429 rate_limited`: download presign burst limit exceeded (`ActorOrIPPolicy`).
  - `500`/`503`: storage presign or DB failure masked cleanly (`SEC6`; presigned URLs are never logged by `AccessLog`).

## Config / Env Vars
- None directly in handler (`DOWNLOAD_URL_TTL` `<= 5m` and `STORAGE_*` are injected into `ResourceService` via `services/pkg/config/config.go` in `cmd/server/main.go`).

## Test Notes
- Handler unit tests (`download_test.go` using `net/http/httptest` and mock `DownloadServicer`):
  - Missing `Actor` returns `401 unauthorized`; invalid `{id}` or `{fileId}` returns `400 validation_error`.
  - Empty POST body defaults `input.Disposition` to `"attachment"` and returns `201 Created` with `download_id`, `file_id`, `url`, `expires_at`, and `disposition`.
  - Valid `{"disposition": "inline"}` forwards `"inline"` to `svc.CreateDownloadURL`; unknown fields (`{"disposition": "inline", "extra": 1}`) return `400 invalid_json`.
  - Propagates `404 not_found` for quarantine/unpublished/mismatched files (`CHK7`) and `422 validation_error` for `{"disposition": "script"}`.
