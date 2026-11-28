# `services/resource/internal/repository/resource.go`

## Purpose
PostgreSQL data-access contract and repository implementation for resource authoring, drafts, revisions, direct-upload sessions, daily upload quota tracking, idempotent submissions, owner metadata edits, and published resource viewing/related-item queries (`UPL1-8`, `RES1`, `RES7`, `SEC5`, `SEC6`, `20261125000300`, `20261125000800`, `20261125001000`, `20261125001100`).

**Architectural & Contradiction Reconciliation**:
- **Consolidation with `services/resource/internal/repository/resource_repo.go` (`blueprint/CHECKLIST.md`, `services/resource/cmd/server/main.go.md`)**:
  - In the canonical `services/resource` layout, `*ResourceRepo` (`NewResourceRepo(pool *db.Pool)`) and all resource DTOs live in `services/resource/internal/repository/resource_repo.go`.
  - If `services/resource/internal/repository/resource.go` is retained in `package repository` (e.g., holding the `ResourceRepository` interface and type aliases while `resource_repo.go` holds `*ResourceRepo`), its method signatures and DTOs **must** match `resource_repo.go` exactly without duplicate struct declarations.
- **Fixes 6 contradictions from the earlier thin stub**:
  1. **Unified 4-arg `SubmitResource` replaces separate `Submit` / `SubmitReplacement` & returns `submission_id` (`20261125000800`)**: Earlier stub had `Submit(...)` returning *check job ID* and returning `errors.Conflict` on duplicate idempotency keys. In SQL, `app_private.submit_resource(actor_id, resource_uuid, request_key, revision_uuid)` returns **`resource_submissions.id`** (the `submission_id`), handles both initial drafts (`revision_uuid = NULL`) and replacement revisions (`revision_uuid = <new_rev_id>`), and **returns the existing `submission_id`** idempotently when `(idempotency_key, resource_id, submitted_by, revision_id)` match (`Conflict` `409` only if the same key is reused for a different resource/actor/revision).
  2. **`EditContributionMetadata` uses `tagIDs []uuid.UUID`, not tag names (`20261125001000`)**: `app_private.edit_contribution(actor, resource_uuid, new_title, new_description, new_tags uuid[])` accepts `uuid[]` of active `public.tags.id` values (max 5), preserving `current_revision_id` and `status`.
  3. **Partial drafts allowed (`UPL6`, `20261125000300`, `20261125001100`)**: `CreateDraft` and `UpdateDraft` accept nullable `OfferingID`, `ResourceTypeID`, and `Title` while `status = 'draft'`, allowing students requesting missing catalogue entries via `public.catalogue_requests` to save a draft first. Includes `HasOpenCatalogueRequest` so submission blocks until open requests resolve.
  4. **Exact `public.resource_files` columns (NO `mime_type`, NO `filename`)**: `public.resource_files` stores `(id, revision_id, slot, original_name, byte_size, storage_provider, storage_container, object_key, storage_state, upload_completed_at, detected_format, sha256, antivirus_result, check_status, extracted_text, extracted_pages, duplicate_of_file_id, created_at)`. Replaces `RecordFileMetadata(revisionID, filename, mimeType, sizeBytes)` with `CreateUploadSession`, `GetFileForUploadCompletion`, `MarkFileUploadCompleted`, and `RemoveDraftFile`.
  5. **Quota tracking returns full `UploadQuotaStatus` (`UPL8`, `20261125000200`, `20261125000300`)**: Replaces `CheckDailyQuota` `(int, error)` with `GetUploadQuota` reading `public.platform_settings` (`daily_upload_limit`, `upload_timezone`) and `public.upload_daily_usage` for `timezone(cfg.upload_timezone, now())::date`.
  6. **Canonical `*db.Pool` and `db.MapPGError` (`services/pkg/db/postgres.go`)**: Replaces `pkg/errors` references and adds missing `GetContributionForOwner`, `ListContributionsByUploader`, `DeleteDraft`, `CreateRevision`, `GetResourceDetail`, and `ListRelatedResources`.

## Imports
- `context`
- `errors`
- `fmt`
- `net/http`
- `time`
- `github.com/google/uuid`
- `github.com/jackc/pgx/v5`
- `github.com/nustverse/nustverse/services/pkg/db`

## Exports
```go
package repository

// ResourceRepository defines the canonical persistence contract implemented by *ResourceRepo
// in services/resource/internal/repository/resource_repo.go.
type ResourceRepository interface {
	GetUploadQuota(ctx context.Context, userID uuid.UUID) (UploadQuotaStatus, error)
	ListContributionsByUploader(ctx context.Context, uploaderID uuid.UUID, status *string, limit, offset int) ([]ContributionSummary, int64, error)
	GetContributionForOwner(ctx context.Context, uploaderID, resourceID uuid.UUID) (ContributionDetail, error)
	CreateDraft(ctx context.Context, p CreateDraftParams) (ContributionDetail, error)
	UpdateDraft(ctx context.Context, p UpdateDraftParams) (ContributionDetail, error)
	DeleteDraft(ctx context.Context, uploaderID, resourceID uuid.UUID) ([]FileStorageRef, error)
	EditContributionMetadata(ctx context.Context, actorID, resourceID uuid.UUID, title string, description *string, tagIDs []uuid.UUID) (ContributionDetail, error)
	CreateRevision(ctx context.Context, p CreateRevisionParams) (ResourceRevisionView, error)
	CreateUploadSession(ctx context.Context, p CreateUploadSessionParams) (UploadSessionRecord, error)
	GetFileForUploadCompletion(ctx context.Context, uploaderID, resourceID, revisionID, fileID uuid.UUID) (FileStorageRef, error)
	MarkFileUploadCompleted(ctx context.Context, uploaderID, resourceID, revisionID, fileID uuid.UUID, actualSize int64) (ResourceFileView, error)
	RemoveDraftFile(ctx context.Context, uploaderID, resourceID, revisionID, fileID uuid.UUID) (FileStorageRef, error)
	SubmitResource(ctx context.Context, actorID, resourceID, idempotencyKey uuid.UUID, revisionID *uuid.UUID) (uuid.UUID, error)
	HasOpenCatalogueRequest(ctx context.Context, resourceID uuid.UUID) (bool, error)
	GetResourceDetail(ctx context.Context, actorID, resourceID uuid.UUID, includeUnpublishedForPrivileged bool) (ResourceDetail, error)
	ListRelatedResources(ctx context.Context, resourceID uuid.UUID, limit int) ([]RelatedResource, error)
}
```
*(Concrete struct `ResourceRepo`, constructor `NewResourceRepo(pool *db.Pool) *ResourceRepo`, and DTOs `TagRef`, `ResourceFileView`, `ResourceRevisionView`, `LinkedCatalogueRequest`, `DuplicateFlagView`, `ContributionSummary`, `ContributionDetail`, `ResourceDetail`, `RelatedResource`, `UploadQuotaStatus`, `CreateDraftParams`, `UpdateDraftParams`, `CreateRevisionParams`, `CreateUploadSessionParams`, `UploadSessionRecord`, `FileStorageRef` live in `services/resource/internal/repository/resource_repo.go`.)*

## Connections to Other Files
- **Canonical implementation**: `services/resource/internal/repository/resource_repo.go` (`*ResourceRepo`).
- **Database layer**: `services/pkg/db/postgres.go` (`db.Pool`, `db.Querier`, `WithTx`, `WithReadTx`, `MapPGError`, `*db.AppError`).
- **Consumed by**:
  - `services/resource/internal/service/upload_service.go` (`UploadService`)
  - `services/resource/internal/service/resource_service.go` (`ResourceService`)
  - `services/resource/internal/service/resource.go` (`ResourceLifecycleService`)
- **Constructed in**: `services/resource/cmd/server/main.go`.
- **Coordinates storage refs with**: `services/pkg/storage/storage.go` (`storage_provider`, `storage_container`, `object_key`) and `services/worker-file-check/internal/consumer/job_runner.go`.

## Endpoints / Logic Owned
*(Repository layer — exposes no HTTP routes directly; backs `/api/v1/me/upload-quota`, `/api/v1/me/resources`, `/api/v1/resources/drafts`, `/api/v1/resources/{id}/draft`, `/api/v1/resources/{id}/manage`, `/api/v1/resources/{id}/metadata`, `/api/v1/resources/{id}/revisions*`, `/api/v1/resources/{id}/submit`, `/api/v1/resources/{id}`, and `/api/v1/resources/{id}/related`.)*
- **Quota & Authoring Reads**:
  - `GetUploadQuota`: reads `platform_settings` (`daily_upload_limit`, `upload_timezone`) and `upload_daily_usage` for `timezone(cfg.upload_timezone, now())::date`.
  - `ListContributionsByUploader` / `GetContributionForOwner`: loads owner's resources, revisions, `file_check_jobs` (`state`, `last_error`), `resource_files`, `resource_tags`, `resource_duplicate_flags`, latest `audit_log` decision, and linked `catalogue_requests`.
- **Drafts & Metadata Edits**:
  - `CreateDraft` / `UpdateDraft` / `DeleteDraft`: atomic `WithTx` draft operations; `DeleteDraft` restricts deletion to `status = 'draft'` (`first_submitted_at IS NULL`) and returns `FileStorageRef`s so `UploadService` can purge quarantine blobs best-effort.
  - `EditContributionMetadata`: calls `SELECT app_private.edit_contribution($1, $2, $3, $4, $5)` inside `WithTx` (`20261125001000`), keeping `current_revision_id` and `status` untouched while `resources_search` trigger refreshes `resource_search_documents`.
- **Revisions, Direct Upload Sessions & Submission**:
  - `CreateRevision`: creates `revision_number = max + 1` in `resource_revisions`. Updates `resources.current_revision_id` immediately only when `resources.status = 'draft'`; for `published` / post-submit replacements, preserves `current_revision_id` until `SubmitResource` runs.
  - `CreateUploadSession` / `GetFileForUploadCompletion` / `MarkFileUploadCompleted` / `RemoveDraftFile`: manages `resource_files` (slots `1..5`, `storage_state = 'quarantine'`) and `upload_sessions` (`<= 10 minutes`).
  - `HasOpenCatalogueRequest`: checks `catalogue_requests` where `resource_id = $1 AND status IN ('pending_moderator', 'pending_admin')`.
  - `SubmitResource`: executes `SELECT app_private.submit_resource($1, $2, $3, $4)` (`20261125000800`), which serializes on `profiles FOR UPDATE`, resolves idempotency keys, checks profile/metadata/files/sharing rights, increments `upload_daily_usage` on first submission only, inserts `resource_submissions` and `file_check_jobs` (firing `file_check_jobs_outbox` -> `event_outbox`), and transitions `resources.status` to `'processing'` (firing `resources_outbox`).
- **Published Viewing & Related**:
  - `GetResourceDetail`: `WithReadTx` query enforcing `status = 'published'` for ordinary students while allowing owners (`uploader_id = actorID`) or privileged reviewers (`includeUnpublishedForPrivileged = true`) to inspect non-published states.
  - `ListRelatedResources`: `WithReadTx` query returning up to `limit` other `published` resources in the same `course_id`, ordered by helpful count desc then `published_at DESC`.

## DB Tables & Columns Touched
- `public.resources` (`id`, `uploader_id`, `offering_id`, `resource_type_id`, `title`, `description`, `status`, `current_revision_id`, `first_submitted_at`, `pending_since`, `published_at`, `created_at`, `updated_at`)
- `public.resource_revisions` (`id`, `resource_id`, `revision_number`, `content_kind`, `link_url`, `sharing_rights_confirmed_at`, `check_status`, `created_at`)
- `public.resource_files` (`id`, `revision_id`, `slot`, `original_name`, `byte_size`, `storage_provider`, `storage_container`, `object_key`, `storage_state`, `upload_completed_at`, `detected_format`, `sha256`, `antivirus_result`, `check_status`, `extracted_pages`, `duplicate_of_file_id`, `created_at`)
- `public.resource_tags` (`resource_id`, `tag_id`) and `public.tags` (`id`, `name`, `is_active`)
- `public.upload_sessions` (`id`, `file_id`, `requested_by`, `created_at`, `expires_at`, `completed_at`)
- `public.upload_daily_usage` (`user_id`, `upload_date`, `submission_count`) and `public.platform_settings` (`daily_upload_limit`, `upload_timezone`)
- `public.resource_submissions` (`id`, `resource_id`, `revision_id`, `submitted_by`, `idempotency_key`, `created_at`)
- `public.file_check_jobs` (`id`, `revision_id`, `state`, `last_error`) and `public.resource_duplicate_flags` (`resource_id`, `candidate_resource_id`, `similarity`)
- `public.catalogue_requests` (`id`, `resource_id`, `kind`, `proposed_name`, `proposed_code`, `status`, `resolved_course_id`, `resolved_instructor_id`, `resolved_term_id`, `resolved_resource_type_id`, `reviewed_at`, `review_reason`, `created_at`)
- `public.audit_log` (`entity_type`, `entity_id`, `action`, `reason`, `created_at`)
- `public.profile_directory` (`id`, `display_name`, `year_tag`), `public.course_offerings`, `public.courses`, `public.schools`, `public.terms`, `public.instructors`, `public.resource_types`
- `public.helpful_votes`, `public.bookmarks`, `public.resource_reports`, `public.resource_downloads`
- SQL functions: `app_private.submit_resource(uuid, uuid, uuid, uuid)` and `app_private.edit_contribution(uuid, uuid, text, text, uuid[])`.

## Error Handling
- All PostgreSQL errors are translated via `db.MapPGError(err)` (`services/pkg/db/postgres.go`):
  - `pgx.ErrNoRows` / `P0002` -> `404 not_found`
  - `42501` (`"Verified complete profile required"`, `"Contribution owner required"`) -> `403 forbidden`
  - `23505` (`resource_files_revision_id_slot_key`) -> `409 conflict`
  - `23514` (`resource_tags_limit`, `byte_size` `1..26214400`, `link_url` `^https?://...`) -> `422 validation_error`
  - `P0001` (`"Daily upload limit reached"` -> `429 quota_exceeded`; `"Idempotency key already used"` -> `409 conflict`; `"Complete all file uploads before submission"` / `"Sharing rights confirmation required"` -> `422 validation_error`).

## Config / Env Vars
- None directly; operates over `*db.Pool` configured via `DATABASE_URL` and `DB_*` settings in `services/pkg/config/config.go`.

## Test Notes
- Integration tests against disposable PostgreSQL 17.12 (`supabase/migrations/20261125000100`–`20261125001200`):
  - `SubmitResource` returns identical `submission_id` on retry with the same `(actor_id, resource_id, idempotency_key, revision_id)` and returns `409 conflict` when reusing the key for a different resource.
  - 16th distinct submission in an `Asia/Karachi` day fails with `429 quota_exceeded`; replacement revisions (`first_submitted_at IS NOT NULL`) succeed without incrementing `upload_daily_usage`.
  - `EditContributionMetadata` updates `title`, `description`, and `resource_tags` via `app_private.edit_contribution` while keeping `published` status intact and refreshing `resource_search_documents`.
  - `GetResourceDetail` hides non-published resources (`404`) from non-owners/non-privileged students.
