# `services/resource/internal/service/resource.go`

## Purpose
Business logic and service-contract specification for the full NustVerse resource lifecycle: draft authoring, quarantine direct-upload presigning and byte-size verification, idempotent submission and revision replacement, owner metadata edits, published resource viewing, same-course related discovery, clean-bucket signed downloads/previews, and student interactions (`UPL1-8`, `CHK1`, `CHK7`, `RES1-7`, `MOD5`, `SEC5`, `20261125000300`, `20261125000500`, `20261125000600`, `20261125000800`, `20261125001000`, `20261125001100`).

**Architectural & Contradiction Reconciliation**:
- **Consolidation into `upload_service.go` and `resource_service.go` (`blueprint/CHECKLIST.md`, `services/resource/cmd/server/main.go.md`)**:
  - In the canonical `services/resource` architecture, this combined interface is split cleanly into two cohesive services:
    - `services/resource/internal/service/upload_service.go` (`UploadService`: quota, drafts, owner metadata edits, revisions, quarantine upload sessions, file completion, draft file removal, and submission/replacement).
    - `services/resource/internal/service/resource_service.go` (`ResourceService`: published resource detail, related resources, clean-bucket download/preview presigning, bookmarks, helpful votes, and reports).
  - If `services/resource/internal/service/resource.go` is retained during refactoring (e.g., as a unified facade or package-level interface), it **must** expose the exact reconciled methods, `middleware.Actor`, `repository.*` DTOs, and `storage.Client` contracts below rather than duplicating or contradicting `upload_service.go` and `resource_service.go`.
- **Fixes 6 contradictions from the earlier thin stub**:
  1. **Transactional outbox instead of direct NATS `upload.submitted` publishing (`20261125000600`, `20261125000800`, `REL3`)**: Earlier stub claimed *"After `Submit`, publishes `upload.submitted` event to NATS JetStream."* **False!** `app_private.submit_resource` inserts into `public.file_check_jobs`, whose `AFTER INSERT` trigger `file_check_jobs_outbox` (`app_private.enqueue_workflow_event()`) atomically inserts **`topic = 'resource.check_requested'`** into `public.event_outbox` in the same DB transaction; `events.OutboxRelay` (`services/pkg/events/outbox.go`) then publishes `nustverse.resource.check_requested` to JetStream stream `NUSTVERSE_EVENTS`. This service has **zero** direct NATS publisher calls on `Submit`.
  2. **Unified revision + submit flow replaces separate `SubmitReplacement` (`20261125000800`, `upload.go.md`)**: Replacing files or a link on a `published`, `changes_requested`, `rejected`, `check_failed`, or `archived` resource calls `CreateRevision` (keeping `resources.current_revision_id` on the published version while uploads proceed) and then `Submit` with `revision_id`, invoking `app_private.submit_resource(actor_id, resource_uuid, request_key, revision_uuid)`. Only upon `Submit` does the listing transition to `'processing'` and disappear from search until re-approved (`application-schema.md`).
  3. **Drafts allow incomplete fields & open catalogue requests block submission (`UPL6`, `20261125001100`)**: `CreateDraft` and `UpdateDraft` accept partial payloads (`offering_id`, `resource_type_id`, `title` may be `NULL` in `'draft'`). `Submit` verifies `HasOpenCatalogueRequest(resourceID) == false` (`422 catalogue_request_pending`), complete offering/type/title (`5..120` chars), active `resource_types.is_active`, sharing confirmation (`sharing_rights_confirmed_at`), and completed uploads.
  4. **Link URLs allow `http://` and `https://` (`20261125000300`)**: Earlier stub restricted to HTTPS only; PostgreSQL `resource_revisions` `CHECK` constraint enforces `link_url ~* '^https?://[^/[:space:]]+[^[:space:]]*$'` (`http` or `https`, matching `UPL3` / `upload_service.go`).
  5. **Canonical clean download signature (`RES2`, `RES3`, `CHK7`)**: Replaces `GetDownloadURL(ctx, actorID, fileID) (string, error)` with `CreateDownloadURL(ctx, actor, resourceID, fileID, DownloadURLInput) (DownloadURLResponse, error)` which inserts `public.resource_downloads`, verifies `fileRef.ResourceID == resourceID`, coerces `"inline"` preview to `false` for non-`pdf`/`jpg`/`png` formats, and presigns strictly against `storage.BucketClean` (`<= 5m`).
  6. **Canonical `middleware.Actor`, `storage.Client`, and `repository.*` DTOs**: Replaces raw `actorID uuid.UUID` and `model.*` stubs with `middleware.Actor`, `storage.Client` (`MinIO` or `Azure Blob`), and `repository.*` / `service.*` structs.

## Imports
- `context`
- `log/slog`
- `time`
- `github.com/google/uuid`
- `github.com/nustverse/nustverse/services/pkg/config`
- `github.com/nustverse/nustverse/services/pkg/db`
- `github.com/nustverse/nustverse/services/pkg/middleware`
- `github.com/nustverse/nustverse/services/pkg/storage`
- `github.com/nustverse/nustverse/services/resource/internal/repository`

## Exports
```go
package service

// ResourceLifecycleService captures the combined authoring + viewing contract
// implemented across UploadService (upload_service.go) and ResourceService (resource_service.go).
type ResourceLifecycleService interface {
	// Authoring, quota, drafts, revisions, uploads & submission (upload_service.go)
	GetMyQuota(ctx context.Context, actor middleware.Actor) (repository.UploadQuotaStatus, error)
	ListMyContributions(ctx context.Context, actor middleware.Actor, status *string, limit, offset int) ([]repository.ContributionSummary, int64, error)
	GetMyContribution(ctx context.Context, actor middleware.Actor, resourceID uuid.UUID) (repository.ContributionDetail, error)
	CreateDraft(ctx context.Context, actor middleware.Actor, input CreateDraftInput) (repository.ContributionDetail, error)
	UpdateDraft(ctx context.Context, actor middleware.Actor, resourceID uuid.UUID, input UpdateDraftInput) (repository.ContributionDetail, error)
	DeleteDraft(ctx context.Context, actor middleware.Actor, resourceID uuid.UUID) error
	EditPublishedMetadata(ctx context.Context, actor middleware.Actor, resourceID uuid.UUID, input EditMetadataInput) (repository.ContributionDetail, error)
	CreateRevision(ctx context.Context, actor middleware.Actor, resourceID uuid.UUID, input CreateRevisionInput) (repository.ResourceRevisionView, error)
	CreateUploadSession(ctx context.Context, actor middleware.Actor, resourceID, revisionID uuid.UUID, input CreateUploadSessionInput) (UploadSessionResponse, error)
	CompleteFileUpload(ctx context.Context, actor middleware.Actor, resourceID, revisionID, fileID uuid.UUID) (repository.ResourceFileView, error)
	RemoveDraftFile(ctx context.Context, actor middleware.Actor, resourceID, revisionID, fileID uuid.UUID) error
	Submit(ctx context.Context, actor middleware.Actor, resourceID uuid.UUID, input SubmitInput) (SubmitResult, error)

	// Published viewing, clean downloads & interactions (resource_service.go)
	GetResource(ctx context.Context, actor middleware.Actor, resourceID uuid.UUID) (repository.ResourceDetail, error)
	ListRelated(ctx context.Context, actor middleware.Actor, resourceID uuid.UUID, limit int) ([]repository.RelatedResource, error)
	CreateDownloadURL(ctx context.Context, actor middleware.Actor, resourceID, fileID uuid.UUID, input DownloadURLInput) (DownloadURLResponse, error)
	AddBookmark(ctx context.Context, actor middleware.Actor, resourceID uuid.UUID) (bool, error)
	RemoveBookmark(ctx context.Context, actor middleware.Actor, resourceID uuid.UUID) error
	ListMyBookmarks(ctx context.Context, actor middleware.Actor, limit, offset int) ([]repository.BookmarkItem, int64, error)
	AddHelpfulVote(ctx context.Context, actor middleware.Actor, resourceID uuid.UUID) (repository.HelpfulVoteResult, error)
	RemoveHelpfulVote(ctx context.Context, actor middleware.Actor, resourceID uuid.UUID) (repository.HelpfulVoteResult, error)
	CreateReport(ctx context.Context, actor middleware.Actor, resourceID uuid.UUID, input CreateReportInput) (repository.ReportResult, error)
}

// CompositeFacade optionally composes *UploadService and *ResourceService when
// a caller expects a single ResourceLifecycleService dependency.
type CompositeFacade struct {
	*UploadService
	*ResourceService
}

func NewCompositeFacade(upload *UploadService, resource *ResourceService) *CompositeFacade
```
*(Input/output structs `CreateDraftInput`, `UpdateDraftInput`, `EditMetadataInput`, `CreateRevisionInput`, `CreateUploadSessionInput`, `UploadSessionResponse`, `SubmitInput`, `SubmitResult` are defined in `upload_service.go`; `DownloadURLInput`, `DownloadURLResponse`, `CreateReportInput` are defined in `resource_service.go`.)*

## Connections to Other Files
- Canonical split implementations:
  - `services/resource/internal/service/upload_service.go` (`UploadService`)
  - `services/resource/internal/service/resource_service.go` (`ResourceService`)
  - `services/resource/internal/service/storage.go` (`ResourceStorage`, optional storage wrapper)
- Consumes `repository.ResourceRepository` (`services/resource/internal/repository/resource_repo.go`) and `repository.InteractionRepository` (`services/resource/internal/repository/interaction_repo.go`).
- Consumes `storage.Client` (`services/pkg/storage/storage.go`, backed by `services/pkg/storage/minio.go` or `azureblob.go`).
- Consumes `config.StorageConfig` (`services/pkg/config/config.go`), `middleware.Actor` (`services/pkg/middleware/auth.go`), and `*db.AppError` (`services/pkg/db/postgres.go`).
- Consumed by `services/resource/internal/handler/upload.go`, `draft.go`, `resource.go`, `download.go`, and `interaction.go`.
- Outbox events triggered by `Submit` are relayed asynchronously by `events.OutboxRelay` in `services/resource/cmd/server/main.go`.

## Endpoints / Logic Owned
*(Service layer — owns no HTTP routes directly; enforces business invariants across `/api/v1/me/*` and `/api/v1/resources/*`.)*
- **Profile & Ownership Gates (`AUTH4`, `PROF1`, `UPL7`)**:
  - Every authoring, viewing, download, and interaction method requires `actor.IsActiveStudent()` (email verified, profile complete, not suspended).
  - Owners can view/edit their own drafts/contributions; moderators and administrators may inspect unpublished resources via `GetResource` (`includeUnpublishedForPrivileged = true`), while regular students receive `404` on non-`published` items.
- **Upload Validation & Direct Quarantine Flow (`UPL1-4`, `CHK7`, `SEC5`)**:
  - Allowed formats: `pdf`, `docx`, `pptx`, `xlsx`, `jpg`, `png`, `zip`; max `5` files per revision (`slot 1..5`), each `1..26214400` bytes (`25 MiB`), OR one `http(s)` `link_url`.
  - File bytes **never pass through** `services/resource`: `CreateUploadSession` issues `<= 10m` `PresignedPut` URLs strictly to `BucketQuarantine`; `CompleteFileUpload` calls `storage.StatObject` on `BucketQuarantine` to verify existence and exact byte size before marking `upload_completed_at`.
- **Quota & Idempotent Submission (`UPL8`, `REL3`, `20261125000800`)**:
  - Daily limit of `15` new resources/day in `Asia/Karachi` (`platform_settings.daily_upload_limit`, `upload_daily_usage`). Drafts and replacement revisions (`first_submitted_at IS NOT NULL`) do **not** consume quota.
  - `Submit` blocks submission (`422 catalogue_request_pending`) if an open `catalogue_requests` row exists for the resource, then invokes `app_private.submit_resource(actor, resourceID, idempotencyKey, revisionID)`, atomically recording `resource_submissions`, transitioning status to `'processing'`, inserting `file_check_jobs`, and firing `file_check_jobs_outbox` -> `event_outbox` (`resource.check_requested`).
- **Owner Metadata Edits (`UPL7`, `20261125001000`)**:
  - `EditPublishedMetadata` invokes `app_private.edit_contribution`, updating `title` (`5..120` chars), `description`, and `resource_tags` (max `5` active tags) while preserving `current_revision_id` and `'published'` state and automatically refreshing `public.resource_search_documents`.
- **Clean-Bucket Downloads, Previews & Interactions (`RES1-7`, `MOD5`, `20261125000500`)**:
  - `CreateDownloadURL` inserts `public.resource_downloads` (trigger `app_private.require_downloadable_file` ensures `r.status = 'published'`, current revision, `storage_state = 'clean'`, `check_status = 'passed'`), allows `"inline"` only for `pdf`/`jpg`/`png`, and presigns `<= 5m` GET from `BucketClean` exclusively.
  - `CreateReport` validates reason category (`wrong_course`, `duplicate`, `broken_file_or_link`, `copyright`, `inappropriate`, `other`); DB trigger `hide_after_reports` auto-hides the resource and removes it from `resource_search_documents` at `3` distinct reporters.

## DB Tables & Columns Touched
Delegated to `ResourceRepository` and `InteractionRepository`:
- `public.resources`, `public.resource_revisions`, `public.resource_files`, `public.resource_tags`, `public.tags`, `public.upload_sessions`, `public.upload_daily_usage`, `public.resource_submissions`, `public.file_check_jobs`, `public.catalogue_requests`, `public.platform_settings`, `public.bookmarks`, `public.helpful_votes`, `public.resource_reports`, `public.resource_downloads`, `public.audit_log`, `public.event_outbox` (via trigger), `public.resource_search_documents` (via trigger).
- SQL functions: `app_private.submit_resource(uuid, uuid, uuid, uuid)` and `app_private.edit_contribution(uuid, uuid, text, text, uuid[])`.

## Error Handling
- Pre-DB validation failures return `*db.AppError` with `HTTPStatus: 422` (`validation_error`, `catalogue_request_pending`, `upload_missing_object`, `upload_size_mismatch`).
- Ownership/incomplete-profile errors return `403 forbidden`; missing or non-published/quarantined resources return `404 not_found`; state/slot/idempotency conflicts return `409 conflict`; daily quota exhaustion returns `429 quota_exceeded`.
- Best-effort quarantine cleanup failures on `DeleteDraft` / `RemoveDraftFile` log at `Warn` level and do not roll back committed DB deletes.

## Config / Env Vars
- Consumes `config.StorageConfig` (`STORAGE_PROVIDER`, `STORAGE_QUARANTINE_BUCKET`, `STORAGE_CLEAN_BUCKET`, `UPLOAD_URL_TTL` `<= 10m`, `DOWNLOAD_URL_TTL` `<= 5m`).

## Test Notes
- Pure unit tests (`upload_service_test.go`, `resource_service_test.go`) covering:
  - Draft partial-save vs strict submit validation, `catalogue_request_pending` blocking, and `CreateUploadSession` 25 MiB / slot `1..5` / extension enforcement.
  - `CompleteFileUpload` failing on `storage.ErrObjectNotFound` or byte-size mismatch.
  - `Submit` idempotency and replacement revision submission without consuming daily quota.
  - `CreateDownloadURL` enforcing `inline=false` for `.docx`/`.zip`, `inline=true` for `.pdf`/`.jpg`/`.png`, and `BucketClean`-only presigning.
