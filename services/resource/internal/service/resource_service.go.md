# `services/resource/internal/service/resource_service.go`

## Purpose
Orchestrates active-student defense-in-depth, published resource detail retrieval, same-course related resource discovery, short-lived (`<= 5 min`) clean-bucket presigned download and inline preview URL generation, and student interactions (bookmarks, reversible helpful votes, and duplicate-safe reporting with threshold auto-hide) (`RES1-7`, `MOD5`, `CHK7`, `PER4`, `SEC5`, `SEC6`, `supabase/migrations/20261125000500_create_student_interactions.sql`). Sits between `services/resource/internal/handler/{resource,interaction}.go` and `services/resource/internal/repository/{resource,interaction}_repo.go` + `services/pkg/storage/storage.go`.

## Imports
- `context`
- `fmt`
- `log/slog`
- `net/http`
- `slices`
- `strings`
- `time`
- `unicode/utf8`
- `github.com/google/uuid`
- `github.com/nustverse/nustverse/services/pkg/config`
- `github.com/nustverse/nustverse/services/pkg/db`
- `github.com/nustverse/nustverse/services/pkg/middleware`
- `github.com/nustverse/nustverse/services/pkg/storage`
- `github.com/nustverse/nustverse/services/resource/internal/repository`

## Exports
```go
package service

type DownloadURLInput struct {
	Disposition string `json:"disposition,omitempty"` // "attachment" (default) | "inline" (preview for pdf/jpg/png)
}

type DownloadURLResponse struct {
	DownloadID  uuid.UUID `json:"download_id"`
	FileID      uuid.UUID `json:"file_id"`
	URL         string    `json:"url"`
	ExpiresAt   time.Time `json:"expires_at"`
	Disposition string    `json:"disposition"` // effective "attachment" | "inline"
}

type CreateReportInput struct {
	Category string  `json:"category"` // "wrong_course" | "duplicate" | "broken_file_or_link" | "copyright" | "inappropriate" | "other"
	Details  *string `json:"details,omitempty"`
}

type ResourceService struct {
	resRepo    repository.ResourceRepository
	intRepo    repository.InteractionRepository
	store      storage.Client
	storageCfg config.StorageConfig
	logger     *slog.Logger
}

func NewResourceService(
	resRepo repository.ResourceRepository,
	intRepo repository.InteractionRepository,
	store storage.Client,
	storageCfg config.StorageConfig,
	logger *slog.Logger,
) *ResourceService

func (s *ResourceService) GetResource(ctx context.Context, actor middleware.Actor, resourceID uuid.UUID) (repository.ResourceDetail, error)
func (s *ResourceService) ListRelated(ctx context.Context, actor middleware.Actor, resourceID uuid.UUID, limit int) ([]repository.RelatedResource, error)
func (s *ResourceService) CreateDownloadURL(ctx context.Context, actor middleware.Actor, resourceID, fileID uuid.UUID, input DownloadURLInput) (DownloadURLResponse, error)
func (s *ResourceService) AddBookmark(ctx context.Context, actor middleware.Actor, resourceID uuid.UUID) (bool, error)
func (s *ResourceService) RemoveBookmark(ctx context.Context, actor middleware.Actor, resourceID uuid.UUID) error
func (s *ResourceService) ListMyBookmarks(ctx context.Context, actor middleware.Actor, limit, offset int) ([]repository.BookmarkItem, int64, error)
func (s *ResourceService) AddHelpfulVote(ctx context.Context, actor middleware.Actor, resourceID uuid.UUID) (repository.HelpfulVoteResult, error)
func (s *ResourceService) RemoveHelpfulVote(ctx context.Context, actor middleware.Actor, resourceID uuid.UUID) (repository.HelpfulVoteResult, error)
func (s *ResourceService) CreateReport(ctx context.Context, actor middleware.Actor, resourceID uuid.UUID, input CreateReportInput) (repository.ReportResult, error)
```

Internal helpers:
```go
func requireActiveResourceActor(actor middleware.Actor) error
func validateNonNilUUID(id uuid.UUID, field string) error
func isInlinePreviewableFormat(detectedFormat string) bool
func formatReportReason(category string, details *string) (string, error)
func effectiveDownloadTTL(configured time.Duration) time.Duration
```

## Connections to Other Files
- Consumes `repository.ResourceRepository` (`services/resource/internal/repository/resource_repo.go`) and `repository.InteractionRepository` (`services/resource/internal/repository/interaction_repo.go`).
- Consumes `storage.Client` (`PresignDownload`, `MaxDownloadTTL`, `BucketClean`) from `services/pkg/storage/storage.go`.
- Uses `config.StorageConfig.DownloadURLTTL` from `services/pkg/config/config.go`.
- Uses `middleware.Actor` (`IsActiveStudent()`, `HasRole("moderator")`, `HasRole("administrator")`) from `services/pkg/middleware/auth.go` and `*db.AppError` from `services/pkg/db/postgres.go`.
- Implements both `handler.ResourceServicer` (`services/resource/internal/handler/resource.go`) and `handler.InteractionServicer` (`services/resource/internal/handler/interaction.go`).
- Constructed in `services/resource/cmd/server/main.go`.
- Response contracts align with `ResourceDetail`, `RelatedResource`, `DownloadURLResponse`, `BookmarkItem`, `HelpfulVoteResult`, and `ReportResult` in `frontend/src/lib/api/types.ts`.

## Endpoints / Logic Owned
*(Service layer — exposes no HTTP routes directly; backs all `/api/v1/resources/{id}*` read, download, bookmark, vote, report, and `/api/v1/me/bookmarks` endpoints mounted in `services/resource/internal/router/router.go`.)*

- **Active-Student Defense-in-Depth (`requireActiveResourceActor`)**:
  - Every method verifies `actor.IsActiveStudent()` (`EmailVerified && !IsSuspended && HasProfile && ProgrammeID != nil && AdmissionYear != nil`), returning `*db.AppError` (`403 forbidden`, `"Active verified profile required"`) before querying PostgreSQL.
- **Resource Detail & Related (`GetResource`, `ListRelated`, `RES1`, `RES7`, `SEC7`)**:
  - `GetResource`: rejects `resourceID == uuid.Nil` (`422 validation_error`). Sets `includeUnpublishedForPrivileged := actor.HasRole("moderator") || actor.HasRole("administrator")` so moderators/admins can open `pending_review` or `hidden` resources when auditing queues, while ordinary students can open only `published` resources or their own contributions (`404 not_found` otherwise). Normalizes `nil` `Files` and `Tags` slices to `[]`.
  - `ListRelated`: rejects `resourceID == uuid.Nil` (`422 validation_error`), clamps `limit` (`<= 0` -> `6`, `> 12` -> `12`), calls `resRepo.ListRelatedResources(ctx, resourceID, limit)`, and normalizes `nil` slice to `[]repository.RelatedResource{}` (`RES7`).
- **Signed Clean-Bucket Download / Preview (`CreateDownloadURL`, `RES2`, `RES3`, `CHK7`, `SEC5`)**:
  - Rejects `resourceID == uuid.Nil` or `fileID == uuid.Nil` (`422 validation_error`).
  - Normalizes `disposition := strings.ToLower(strings.TrimSpace(input.Disposition))`; defaults `""` to `"attachment"` and rejects values outside `{"attachment", "inline"}` (`422 validation_error`).
  - Bounds `ttl := effectiveDownloadTTL(s.storageCfg.DownloadURLTTL)` to `(0, storage.MaxDownloadTTL]` (`5m` max per `RES2` and `public.resource_downloads` CHECK `expires_at <= created_at + interval '5 minutes'`).
  - Calls `intRepo.CreateDownloadRecord(ctx, actor.UserID, fileID, ttl)` which runs inside `WithTx` and relies on `resource_downloads_available` (`app_private.require_downloadable_file()`) to atomically confirm `r.status = 'published'`, `f.revision_id = r.current_revision_id`, `f.storage_state = 'clean'`, and `f.check_status = 'passed'`, and inserts the `public.resource_downloads` audit record.
  - Verifies `fileRef.ResourceID == resourceID` (`404 not_found` if a caller pairs one resource's ID with another resource's `fileId`).
  - Computes `inline := (disposition == "inline") && isInlinePreviewableFormat(fileRef.DetectedFormat)`, where only `"pdf"`, `"jpg"`, and `"png"` are previewable (`RES3`); `"docx"`, `"pptx"`, `"xlsx"`, and `"zip"` always fall back to `"attachment"` so browsers download rather than attempt unsafe inline execution.
  - Calls `s.store.PresignDownload(ctx, fileRef.ObjectKey, fileRef.OriginalName, inline, ttl)` targeting `BucketClean` exclusively (`CHK7`, `SEC5`: never serves quarantine). Sets `EffectiveDisposition` (`"inline"` or `"attachment"`) and returns `DownloadURLResponse` with `rec.DownloadID` and `presigned.ExpiresAt`.
- **Bookmarks & Helpful Votes (`AddBookmark`, `RemoveBookmark`, `ListMyBookmarks`, `AddHelpfulVote`, `RemoveHelpfulVote`, `RES4`, `RES5`, `PER4`)**:
  - `AddBookmark` / `RemoveBookmark`: reject `resourceID == uuid.Nil` (`422`), require active student (`403`); `RemoveBookmark` calls `intRepo.RemoveBookmark` and discards the `bool` result (returning `error` for `204 No Content`).
  - `ListMyBookmarks`: clamps `limit` (`<= 0` -> `20`, `> 100` -> `100`) and `offset >= 0`, and normalizes `nil` slice to `[]repository.BookmarkItem{}`.
  - `AddHelpfulVote` / `RemoveHelpfulVote`: reject `resourceID == uuid.Nil` (`422`), require active student (`403`), and return updated `repository.HelpfulVoteResult` (`helpful_count`, `has_voted_helpful`).
- **Duplicate-Safe Reporting & Threshold Auto-Hide (`CreateReport`, `RES6`, `MOD5`)**:
  - Rejects `resourceID == uuid.Nil` (`422`), requires active student (`403`).
  - `formatReportReason(input.Category, input.Details)`:
    - Normalizes `category := strings.ToLower(strings.TrimSpace(input.Category))` against `{"wrong_course", "duplicate", "broken_file_or_link", "copyright", "inappropriate", "other"}` (`RES6`; `422 validation_error` otherwise).
    - Trims optional `Details`; enforces non-empty `Details` when `category == "other"` and `utf8.RuneCountInString(trimmed) <= 500` (`422 validation_error` otherwise).
    - Formats `category` (when details empty) or `fmt.Sprintf("%s: %s", category, trimmed)`.
  - Calls `intRepo.CreateReport(ctx, actor.UserID, resourceID, reason)`; when `res.AutoHidden` is `true` (distinct report threshold reached in `resource_reports_auto_hide`), logs `s.logger.Info("resource auto-hidden after report threshold", "resource_id", resourceID)`.

## DB Tables & Columns Touched
- Delegates all SQL operations to `ResourceRepository` and `InteractionRepository` (`services/resource/internal/repository/{resource,interaction}_repo.go`):
  - `public.resources` (`id`, `uploader_id`, `offering_id`, `resource_type_id`, `title`, `description`, `status`, `current_revision_id`, `published_at`, `updated_at`)
  - `public.resource_revisions` (`id`, `resource_id`, `content_kind`, `link_url`)
  - `public.resource_files` (`id`, `revision_id`, `slot`, `original_name`, `byte_size`, `storage_provider`, `storage_container`, `object_key`, `storage_state`, `detected_format`, `check_status`)
  - `public.resource_downloads` (`id`, `user_id`, `file_id`, `created_at`, `expires_at`)
  - `public.bookmarks` (`user_id`, `resource_id`, `created_at`)
  - `public.helpful_votes` (`user_id`, `resource_id`, `created_at`)
  - `public.resource_reports` (`user_id`, `resource_id`, `reason`, `created_at`)
  - `public.platform_settings` (`report_hide_threshold`), `public.audit_log`, `public.event_outbox`, `public.resource_search_documents` (via `resource_reports_auto_hide`, `resources_outbox`, and `resources_search` triggers)
  - Read joins: `public.resource_tags`, `public.tags`, `public.profile_directory`, `public.course_offerings`, `public.courses`, `public.schools`, `public.terms`, `public.instructors`, `public.resource_types`
  - Triggers invoked: `app_private.require_visible_interaction()`, `app_private.hide_after_reports()`, `app_private.require_downloadable_file()`.
- Presigns read-only SAS/S3 URLs exclusively against `storage.BucketClean`.

## Error Handling
- Inactive/unverified/suspended/incomplete `Actor` returns `*db.AppError` (`403 forbidden`).
- Invalid UUIDs (`uuid.Nil`), invalid `disposition`, invalid report `category`, missing `other` details, or `details > 500` runes return `*db.AppError` (`422 validation_error`).
- Mismatched `fileRef.ResourceID != resourceID` returns `*db.AppError` (`404 not_found`).
- Repository errors (`404 not_found` for unpublished/missing resource or quarantine/superseded file, `409 conflict` on duplicate report, `503 service_unavailable`) propagate unchanged.
- `s.store.PresignDownload` failures log the underlying cause via `s.logger.Error` (`resource_id`, `file_id`, `error`) and return `&db.AppError{HTTPStatus: http.StatusInternalServerError, Code: "internal_error", Message: "Failed to generate download URL", Cause: err}` so raw storage credentials/URLs never leak (`SEC6`, `SEC8`).

## Config / Env Vars
- Uses `config.StorageConfig.DownloadURLTTL` injected via `NewResourceService` (`DOWNLOAD_URL_TTL`, bounded `<= 5m` per `RES2`); `logger` defaults to `slog.Default()` if `nil`.

## Test Notes
- Pure unit tests (`resource_service_test.go`) with mock `ResourceRepository`, mock `InteractionRepository`, and mock `storage.Client`:
  - Inactive/incomplete `Actor` receives `403 forbidden` across all 9 methods without calling repositories; `uuid.Nil` inputs return `422`.
  - `GetResource` sets `includeUnpublishedForPrivileged=true` for `moderator`/`administrator` and `false` for `student`, and normalizes nil `Files`/`Tags` to `[]`.
  - `ListRelated` clamps `limit` to `[1, 12]` (default `6`); `ListMyBookmarks` clamps `limit` to `[1, 100]` (default `20`) and `offset >= 0`.
  - `CreateDownloadURL` rejects `disposition: "script"` (`422`), forces `inline=false` for `docx`/`pptx`/`xlsx`/`zip` even when `"inline"` is requested, allows `inline=true` for `pdf`/`jpg`/`png`, clamps `ttl` to `<= 5m`, returns `404` if `fileRef.ResourceID != resourceID`, and masks `PresignDownload` errors as `500 internal_error`.
  - `RemoveBookmark` succeeds idempotently returning `nil` regardless of `bool` from `intRepo.RemoveBookmark`.
  - `CreateReport` rejects unknown categories (`"spam"`) and `"other"` without `details` or `details > 500` runes (`422`), formats `"wrong_course: belongs to CS-330"`, and propagates `409 conflict` on duplicate report.
