# `services/resource/internal/service/upload_service.go`

## Purpose
Implements business validation, object-storage presigning, direct-upload byte verification, quarantine blob cleanup, owner metadata editing, revision replacement, and idempotent submission orchestration for student resource contributions (`UPL1-8`, `CHK7`, `SEC5`, `SEC6`, `20261125000300`, `20261125000800`, `20261125001000`, `20261125001100`). Implements `handler.UploadServicer` (`services/resource/internal/handler/upload.go`), sitting between `handler/upload.go` and `repository/resource_repo.go` + `storage.Client`.

**Architectural & Contradiction Reconciliation**:
- **Unified revision & replacement workflow (`20261125000800`, `docs/database/application-schema.md`)**: Creating a replacement revision on a `published`, `changes_requested`, `rejected`, `check_failed`, or `archived` resource leaves `resources.current_revision_id` and `status` untouched until `Submit` executes `app_private.submit_resource(actor_id, resource_uuid, request_key, revision_uuid)`, preventing broken public listings while replacement files upload.
- **Draft-linked catalogue option gating (`20261125001100`)**: Before invoking `SubmitResource`, `Submit` calls `repo.HasOpenCatalogueRequest(ctx, resourceID)` and returns `422 catalogue_request_pending` if any linked `catalogue_requests` row is still `'pending_moderator'` or `'pending_admin'`.
- **Provider-agnostic quarantine upload contract (`storage.go.md`, `resource_repo.go.md`)**: Persists `s.store.Provider()` and `s.store.ContainerName(storage.BucketQuarantine)` into `public.resource_files`, clamps presigned `UploadURLTTL <= storage.MaxUploadTTL` (`10m`), and verifies uploaded byte sizes server-side via `s.store.StatObject` rather than relying on browser `Content-Length` headers.

## Imports
- `context`
- `errors`
- `fmt`
- `log/slog`
- `net/http`
- `net/url`
- `path/filepath`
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

type CreateDraftInput struct {
	OfferingID     *uuid.UUID  `json:"offering_id,omitempty"`
	ResourceTypeID *uuid.UUID  `json:"resource_type_id,omitempty"`
	Title          *string     `json:"title,omitempty"`
	Description    *string     `json:"description,omitempty"`
	TagIDs         []uuid.UUID `json:"tag_ids,omitempty"`
}

type UpdateDraftInput struct {
	OfferingID     *uuid.UUID  `json:"offering_id,omitempty"`
	ResourceTypeID *uuid.UUID  `json:"resource_type_id,omitempty"`
	Title          *string     `json:"title,omitempty"`
	Description    *string     `json:"description,omitempty"`
	TagIDs         []uuid.UUID `json:"tag_ids,omitempty"`
}

type EditMetadataInput struct {
	Title       string      `json:"title"`
	Description *string     `json:"description,omitempty"`
	TagIDs      []uuid.UUID `json:"tag_ids"`
}

type CreateRevisionInput struct {
	ContentKind          string  `json:"content_kind"` // "files" | "link"
	LinkURL              *string `json:"link_url,omitempty"`
	ConfirmSharingRights bool    `json:"confirm_sharing_rights"`
}

type CreateUploadSessionInput struct {
	Slot         int16  `json:"slot"` // 1..5
	OriginalName string `json:"original_name"`
	ByteSize     int64  `json:"byte_size"`
	ContentType  string `json:"content_type,omitempty"`
}

type UploadSessionResponse struct {
	SessionID  uuid.UUID            `json:"session_id"`
	FileID     uuid.UUID            `json:"file_id"`
	RevisionID uuid.UUID            `json:"revision_id"`
	Slot       int16                `json:"slot"`
	Upload     storage.PresignedPut `json:"upload"`
	ExpiresAt  time.Time            `json:"expires_at"`
}

type SubmitInput struct {
	IdempotencyKey uuid.UUID  `json:"idempotency_key"`
	RevisionID     *uuid.UUID `json:"revision_id,omitempty"`
}

type SubmitResult struct {
	SubmissionID uuid.UUID                     `json:"submission_id"`
	Resource     repository.ContributionDetail `json:"resource"`
}

type UploadService struct {
	repo       repository.ResourceRepository
	store      storage.Client
	storageCfg config.StorageConfig
	logger     *slog.Logger
}

func NewUploadService(
	repo repository.ResourceRepository,
	store storage.Client,
	storageCfg config.StorageConfig,
	logger *slog.Logger,
) *UploadService

func (s *UploadService) GetMyQuota(ctx context.Context, actor middleware.Actor) (repository.UploadQuotaStatus, error)
func (s *UploadService) ListMyContributions(ctx context.Context, actor middleware.Actor, status *string, limit, offset int) ([]repository.ContributionSummary, int64, error)
func (s *UploadService) GetMyContribution(ctx context.Context, actor middleware.Actor, resourceID uuid.UUID) (repository.ContributionDetail, error)
func (s *UploadService) CreateDraft(ctx context.Context, actor middleware.Actor, input CreateDraftInput) (repository.ContributionDetail, error)
func (s *UploadService) UpdateDraft(ctx context.Context, actor middleware.Actor, resourceID uuid.UUID, input UpdateDraftInput) (repository.ContributionDetail, error)
func (s *UploadService) DeleteDraft(ctx context.Context, actor middleware.Actor, resourceID uuid.UUID) error
func (s *UploadService) EditPublishedMetadata(ctx context.Context, actor middleware.Actor, resourceID uuid.UUID, input EditMetadataInput) (repository.ContributionDetail, error)
func (s *UploadService) CreateRevision(ctx context.Context, actor middleware.Actor, resourceID uuid.UUID, input CreateRevisionInput) (repository.ResourceRevisionView, error)
func (s *UploadService) CreateUploadSession(ctx context.Context, actor middleware.Actor, resourceID, revisionID uuid.UUID, input CreateUploadSessionInput) (UploadSessionResponse, error)
func (s *UploadService) CompleteFileUpload(ctx context.Context, actor middleware.Actor, resourceID, revisionID, fileID uuid.UUID) (repository.ResourceFileView, error)
func (s *UploadService) RemoveDraftFile(ctx context.Context, actor middleware.Actor, resourceID, revisionID, fileID uuid.UUID) error
func (s *UploadService) Submit(ctx context.Context, actor middleware.Actor, resourceID uuid.UUID, input SubmitInput) (SubmitResult, error)
```

Internal helpers:
```go
var validResourceStatuses = []string{
	"draft", "processing", "pending_review", "published",
	"changes_requested", "rejected", "hidden", "archived", "check_failed",
}

func normalizeOptionalText(v *string, maxRunes int) (*string, bool)
func deduplicateUUIDs(ids []uuid.UUID) []uuid.UUID
func isValidUUIDPtr(id *uuid.UUID) bool
func validateContributionFields(title *string, requireTitle bool, description *string, tagIDs []uuid.UUID) (string, bool)
func validateHTTPURL(raw string) (string, error)
func allowedExtensionAndMIME(filename, contentType string) (string, bool)
func (s *UploadService) effectiveUploadTTL() time.Duration
func (s *UploadService) cleanupQuarantineObjects(ctx context.Context, refs []repository.FileStorageRef)
```

## Connections to Other Files
- Consumes `repository.ResourceRepository` and DTOs from `services/resource/internal/repository/resource_repo.go`.
- Consumes `storage.Client` (`Provider`, `ContainerName`, `BuildObjectKey`, `PresignUpload`, `StatObject`, `DeleteObject`, `MaxFileBytes`, `MaxUploadTTL`, `BucketQuarantine`) from `services/pkg/storage/storage.go`.
- Uses `config.StorageConfig` (`UploadURLTTL`, `QuarantineBucket`) from `services/pkg/config/config.go`.
- Uses `middleware.Actor` (`IsActiveStudent`) from `services/pkg/middleware/auth.go` and `*db.AppError` from `services/pkg/db/postgres.go`.
- Satisfies `handler.UploadServicer` in `services/resource/internal/handler/upload.go` (and `handler/draft.go`).
- Constructed in `services/resource/cmd/server/main.go`.

## Endpoints / Logic Owned
*(Service layer — exposes no HTTP routes directly; backs all 12 contribution/upload endpoints on `UploadHandler`.)*

- **Quota & Contribution Reads (`GetMyQuota`, `ListMyContributions`, `GetMyContribution`)**:
  - Enforces `actor.IsActiveStudent()` (`403 forbidden`).
  - `ListMyContributions`: validates optional `status` against `validResourceStatuses` (`422` if invalid), clamps `limit` (`[1, 100]`, default `20`) and `offset >= 0`, and returns non-nil `[]repository.ContributionSummary{}`.
  - `GetMyContribution`: validates `resourceID != uuid.Nil` (`400`/`422`), returns `ContributionDetail` (including `revisions`, `catalogue_requests`, `duplicate_flags`, and `last_review_reason`).
- **Draft Authoring (`CreateDraft`, `UpdateDraft`, `DeleteDraft`, `UPL1`, `UPL5`, `UPL6`)**:
  - Requires `actor.IsActiveStudent()` (`403`).
  - `CreateDraft` / `UpdateDraft`:
    - Trims `Title` (`<= 120` runes when present; `min 5` is enforced on `Submit` and `EditPublishedMetadata`, allowing incomplete drafts while waiting on a `catalogue_request` per `UPL5`/`UPL6`), trims `Description` (`<= 2000` runes; empty -> `nil`), deduplicates `TagIDs` (`nil` entries rejected; `len <= 5`), and rejects `uuid.Nil` for `OfferingID` / `ResourceTypeID`.
    - `UpdateDraft` delegates to `repo.UpdateDraft` (permitted for `'draft'` and `'changes_requested'`).
  - `DeleteDraft`: delegates to `repo.DeleteDraft` (which requires `status == 'draft'` and `first_submitted_at IS NULL` and returns all `FileStorageRef`s), then invokes `cleanupQuarantineObjects` best-effort so abandoned blobs are deleted from `BucketQuarantine`.
- **Owner Metadata Edits (`EditPublishedMetadata`, `UPL7`, `20261125001000`)**:
  - Requires `actor.IsActiveStudent()` (`403`) and `resourceID != uuid.Nil`.
  - Validates `5 <= utf8.RuneCountInString(trimmedTitle) <= 120`, trims optional `Description` (`<= 2000` runes), deduplicates `TagIDs` (`len <= 5`).
  - Calls `repo.EditContributionMetadata` (`app_private.edit_contribution`), allowing edits across `draft`, `published`, `changes_requested`, `rejected`, and `check_failed` while preserving `current_revision_id` and `published` visibility (`resources_search` refreshes search document automatically).
- **Revisions (`CreateRevision`, `UPL2`, `UPL3`, `UPL4`, `UPL7`)**:
  - Requires `actor.IsActiveStudent()` (`403`) and `input.ConfirmSharingRights == true` (`422` `"You must confirm sharing rights before adding content"`).
  - Validates `ContentKind` in `{"files", "link"}`:
    - `"link"`: requires non-empty `LinkURL` validated via `validateHTTPURL` (`http`/`https`, non-empty hostname, no whitespace, `<= 2048` chars, matching `resource_revisions` regex constraint).
    - `"files"`: rejects non-nil/non-empty `LinkURL` (`422`).
  - Delegates to `repo.CreateRevision` (leaves `resources.current_revision_id` on the published revision during replacement until `Submit` executes).
- **Direct Upload Presigning & Verification (`CreateUploadSession`, `CompleteFileUpload`, `RemoveDraftFile`, `UPL2`, `UPL4`, `CHK7`, `SEC5`)**:
  - `CreateUploadSession`:
    - Validates `actor.IsActiveStudent()`, non-nil UUIDs, `1 <= input.Slot <= 5`, `1 <= input.ByteSize <= storage.MaxFileBytes` (`26,214,400` bytes = 25 MiB), and non-empty `OriginalName` (`<= 255` chars).
    - Calls `allowedExtensionAndMIME(input.OriginalName, input.ContentType)`: accepts `{.pdf, .docx, .pptx, .xlsx, .jpg, .jpeg, .png, .zip}` (`UPL2`; magic-byte verification still runs in `worker-file-check` per `CHK1`) and resolves a safe MIME type.
    - Generates `objectKey := storage.BuildObjectKey(resourceID, revisionID, uuid.New(), input.OriginalName)` and `ttl := s.effectiveUploadTTL()` (clamped `1m..storage.MaxUploadTTL` = `10m`).
    - Calls `repo.CreateUploadSession` with `s.store.Provider()`, `s.store.ContainerName(storage.BucketQuarantine)`, `objectKey`, and `ttl`.
    - Calls `s.store.PresignUpload(ctx, rec.ObjectKey, input.ByteSize, normalizedMIME, ttl)` targeting `BucketQuarantine` exclusively. If presigning fails, best-effort rolls back the DB file row via `repo.RemoveDraftFile` so the slot does not remain blocked.
  - `CompleteFileUpload`:
    - Calls `repo.GetFileForUploadCompletion(ctx, actor.UserID, resourceID, revisionID, fileID)` to confirm ownership, unsubmitted state, and storage key.
    - Calls `s.store.StatObject(ctx, storage.BucketQuarantine, ref.ObjectKey)`:
      - `storage.ErrObjectNotFound` -> returns `422` (`Code: "upload_missing_object"`).
      - `stat.SizeBytes <= 0 || stat.SizeBytes > storage.MaxFileBytes || stat.SizeBytes != ref.ExpectedBytes` -> returns `422` (`Code: "upload_size_mismatch"`).
    - Calls `repo.MarkFileUploadCompleted(ctx, actor.UserID, resourceID, revisionID, fileID, stat.SizeBytes)`.
  - `RemoveDraftFile`:
    - Calls `repo.RemoveDraftFile` and best-effort deletes `ref.ObjectKey` from `storage.BucketQuarantine`.
- **Idempotent Submission (`Submit`, `UPL1`, `UPL6`, `UPL8`, `20261125000800`, `20261125001100`)**:
  - Requires `actor.IsActiveStudent()` (`403`), `resourceID != uuid.Nil`, and `input.IdempotencyKey != uuid.Nil` (`422` `"idempotency_key is required"`).
  - Calls `repo.HasOpenCatalogueRequest(ctx, resourceID)`: if `true`, returns `422` (`Code: "catalogue_request_pending"`, `"Wait until your pending course, instructor, term, or resource type request is resolved and selected before submitting"`).
  - Calls `repo.SubmitResource(ctx, actor.UserID, resourceID, input.IdempotencyKey, input.RevisionID)` (`app_private.submit_resource`, which enforces complete `title`/`offering_id`/`resource_type_id`, active `resource_type`, sharing confirmation, completed files, and `15/day` `Asia/Karachi` quota only when `first_submitted_at IS NULL`, then creates `file_check_jobs` and `event_outbox` rows atomically).
  - Reloads `repo.GetContributionForOwner` and returns `SubmitResult{SubmissionID, Resource}`.

## DB Tables & Columns Touched
Delegates all SQL to `repository.ResourceRepository` (`services/resource/internal/repository/resource_repo.go`):
- `public.resources`, `public.resource_revisions`, `public.resource_files`, `public.resource_tags`, `public.tags`, `public.upload_sessions`, `public.upload_daily_usage`, `public.resource_submissions`, `public.file_check_jobs`, `public.catalogue_requests`, `public.platform_settings`, `public.event_outbox` (via `file_check_jobs_outbox` trigger)
- SQL functions `app_private.submit_resource(uuid, uuid, uuid, uuid)` and `app_private.edit_contribution(uuid, uuid, text, text, uuid[])`.
- Interacts with `storage.BucketQuarantine` via `storage.Client`.

## Error Handling
- Validation errors return `*db.AppError` with `HTTPStatus: 422` (`Code: "validation_error"`, `"catalogue_request_pending"`, `"upload_missing_object"`, or `"upload_size_mismatch"`).
- Inactive/unverified/suspended actors return `*db.AppError` (`403 forbidden`).
- Repository `*db.AppError` values (`403`, `404`, `409`, `422`, `429 quota_exceeded`, `503`) propagate directly.
- In `cleanupQuarantineObjects`, `storage.ErrObjectNotFound` is ignored idempotently; other storage delete errors log `slog.Warn` (`resource_id`, `file_id`, `object_key`, `error`) without failing committed DB deletes.

## Config / Env Vars
- Uses `config.StorageConfig` (`UploadURLTTL` `<= 10m`, `QuarantineBucket`, `Provider`) injected in `services/resource/cmd/server/main.go`.

## Test Notes
- Unit tests (`upload_service_test.go`) with mock `ResourceRepository` and mock `storage.Client`:
  - `CreateUploadSession` rejects `ByteSize > 26214400`, `ByteSize <= 0`, `Slot = 6`, and `.exe` extensions (`422`), clamps TTL `<= 10m`, and rolls back the DB file row if `PresignUpload` returns an error.
  - `CreateRevision` rejects `ConfirmSharingRights == false`, `ftp://example.com/file.pdf`, and non-empty `link_url` when `content_kind == "files"` (`422`).
  - `CompleteFileUpload` returns `422 upload_missing_object` on `storage.ErrObjectNotFound` and `422 upload_size_mismatch` when uploaded bytes differ from `ExpectedBytes`.
  - `Submit` blocks submission with `422 catalogue_request_pending` when `HasOpenCatalogueRequest` returns `true`, rejects `uuid.Nil` `idempotency_key`, and returns the same `SubmissionID` idempotently on retries.
  - `EditPublishedMetadata` enforces `5..120` rune title and `<= 5` deduplicated tags while preserving `published` status.
