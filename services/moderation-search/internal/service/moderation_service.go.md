# `services/moderation-search/internal/service/moderation_service.go`

## Purpose
Implements role defense-in-depth, review payload and reason validation, pagination/UUID bounds, quarantine-safe inspection normalization, moderation queue orchestration, and post-deletion object-storage cleanup for resource moderation and permanent administrator removal (`MOD1-7`, `CHK7`, `ADM3`, `ADM4`, `PER4`, `supabase/migrations/20261125000400_create_moderation.sql`). Sits between `services/moderation-search/internal/handler/moderation.go` and `services/moderation-search/internal/repository/moderation_repo.go` + `services/pkg/storage/storage.go`.

## Imports
- `context`
- `errors`
- `log/slog`
- `net/http`
- `slices`
- `strings`
- `time`
- `unicode/utf8`
- `github.com/google/uuid`
- `github.com/nustverse/nustverse/services/moderation-search/internal/repository`
- `github.com/nustverse/nustverse/services/pkg/db`
- `github.com/nustverse/nustverse/services/pkg/middleware`
- `github.com/nustverse/nustverse/services/pkg/storage`

## Exports
```go
package service

type ReviewResourceInput struct {
	Decision string  `json:"decision"` // "published" | "changes_requested" | "rejected" | "hidden" | "archived"
	Reason   *string `json:"reason,omitempty"`
}

type ModerationService struct {
	repo    repository.ModerationRepository
	storage storage.Client
	logger  *slog.Logger
}

func NewModerationService(repo repository.ModerationRepository, store storage.Client, logger *slog.Logger) *ModerationService

func (s *ModerationService) ListQueue(ctx context.Context, actor middleware.Actor, filter repository.ModerationQueueFilter) ([]repository.ModerationQueueItem, int64, error)
func (s *ModerationService) ListEscalatedQueue(ctx context.Context, actor middleware.Actor, limit, offset int) ([]repository.ModerationQueueItem, int64, error)
func (s *ModerationService) GetModerationDetail(ctx context.Context, actor middleware.Actor, resourceID uuid.UUID) (repository.ModerationResourceDetail, error)
func (s *ModerationService) ReviewResource(ctx context.Context, actor middleware.Actor, resourceID uuid.UUID, in ReviewResourceInput) error
func (s *ModerationService) ListHiddenResources(ctx context.Context, actor middleware.Actor, limit, offset int) ([]repository.HiddenResourceSummary, int64, error)
func (s *ModerationService) PermanentlyDeleteResource(ctx context.Context, actor middleware.Actor, resourceID uuid.UUID, reason string) error
```

Internal helpers (reusing package-local `clampLimitOffset` from `services/moderation-search/internal/service/notification_service.go`):
```go
func requireModeratorOrAdmin(actor middleware.Actor) error
func requireAdmin(actor middleware.Actor) error
func normalizeOptionalReason(reason *string) (*string, error)
func normalizeRequiredReason(reason string) (string, error)
func bucketForStorageState(state string) (storage.BucketKind, bool)
```

## Connections to Other Files
- Consumes `repository.ModerationRepository` and DTOs (`ModerationQueueFilter`, `ModerationQueueItem`, `ModerationResourceDetail`, `HiddenResourceSummary`, `StorageObjectRef`) from `services/moderation-search/internal/repository/moderation_repo.go`.
- Uses `middleware.Actor` (`IsActiveStudent()`, `HasRole("moderator")`, `HasRole("administrator")`) from `services/pkg/middleware/auth.go`.
- Uses `*db.AppError` from `services/pkg/db/postgres.go`.
- Uses `storage.Client` (`BucketClean`, `BucketQuarantine`, `DeleteObject`, `ErrObjectNotFound`) from `services/pkg/storage/storage.go`.
- Shares package-local `clampLimitOffset` with `services/moderation-search/internal/service/notification_service.go` and `search_service.go`.
- Consumed by `services/moderation-search/internal/handler/moderation.go` (`handler.ModerationServicer`).
- Constructed in `services/moderation-search/cmd/server/main.go`.

## Endpoints / Logic Owned
*(Service layer — exposes no HTTP routes directly; backs the 6 `/api/v1/moderation/*` and `/api/v1/admin/*` endpoints mounted in `services/moderation-search/internal/router/router.go`.)*

- **Role Defense-in-Depth (`requireModeratorOrAdmin`, `requireAdmin`, `MOD1`, `ADM3`)**:
  - `ListQueue`, `GetModerationDetail`, and `ReviewResource` verify `actor.IsActiveStudent() && (actor.HasRole("moderator") || actor.HasRole("administrator"))`, returning `*db.AppError` (`403 forbidden`) before querying the database.
  - `ListEscalatedQueue`, `ListHiddenResources`, and `PermanentlyDeleteResource` verify `actor.IsActiveStudent() && actor.HasRole("administrator")`, returning `*db.AppError` (`403 forbidden`) otherwise (including for non-admin moderators).
- **Queue & Quarantine-Safe Inspection (`ListQueue`, `ListEscalatedQueue`, `GetModerationDetail`, `ListHiddenResources`, `MOD2`, `MOD7`, `CHK7`, `PER4`)**:
  - `ListQueue`: clamps `filter.Limit` and `filter.Offset` via `clampLimitOffset` (`limit <= 0` -> `20`, `limit > 100` -> `100`, `offset < 0` -> `0`), forwards `isAdmin := actor.HasRole("administrator")` to `s.repo.ListQueue`, and normalizes `nil` slice to `[]repository.ModerationQueueItem{}`.
  - `ListEscalatedQueue`: requires admin, clamps `limit`/`offset`, calls `s.repo.ListEscalatedQueue`, and normalizes `nil` slice to `[]repository.ModerationQueueItem{}` (`>72h` items per `platform_settings.moderation_escalation_hours`).
  - `GetModerationDetail`: rejects `resourceID == uuid.Nil` (`422 validation_error`), passes `actor.HasRole("administrator")` to `s.repo.GetModerationDetail`, and normalizes `nil` nested slices (`Tags`, `Files`, `DuplicateFlags`, `Reports`, `AuditHistory`) to empty non-nil slices. Never signs or returns quarantine object URLs (`CHK7`); `Files` contains metadata, `sha256`, and `extracted_preview` only.
  - `ListHiddenResources`: requires admin, clamps `limit`/`offset`, calls `s.repo.ListHiddenResources`, and normalizes `nil` slice to `[]repository.HiddenResourceSummary{}`.
- **Review Decision Validation & Dispatch (`ReviewResource`, `MOD3`, `MOD4`, `MOD5`, `MOD6`)**:
  - Rejects `resourceID == uuid.Nil` (`422 validation_error`).
  - Normalizes `decision := strings.ToLower(strings.TrimSpace(in.Decision))`; validates membership in `{"published", "changes_requested", "rejected", "hidden", "archived"}` (`422 validation_error` otherwise).
  - Normalizes `reason` via `normalizeOptionalReason(in.Reason)`: trims whitespace (`""` -> `nil`), rejects `utf8.RuneCountInString(trimmed) > 500` (`422 validation_error`), and requires a non-nil reason whenever `decision` is `"changes_requested"` or `"rejected"` (`MOD3`: `422 validation_error`, `"A reason is required when requesting changes or rejecting a resource"`).
  - Delegates `(actor.UserID, resourceID, decision, trimmedReason)` to `s.repo.ReviewResource`, which executes `app_private.review_resource` in PostgreSQL to enforce legal state transitions, non-self-approval (`MOD4`), programme-course scope (`MOD1`), 72-hour escalation (`MOD7`), `audit_log` insertion (`MOD6`), `event_outbox` insertion (`NOTF1`, `NOTF4`), and `resource_search_documents` sync (`SRCH8`).
- **Permanent Administrator Deletion & Storage Cleanup (`PermanentlyDeleteResource`, `ADM3`, `MOD6`)**:
  - Rejects `resourceID == uuid.Nil` (`422 validation_error`).
  - Validates `reason` via `normalizeRequiredReason(reason)` (`1..500` UTF-8 runes after trim; `422 validation_error` if blank or oversized).
  - Calls `s.repo.PermanentlyDeleteResource(ctx, actor.UserID, resourceID, trimmedReason)`, which atomically writes `public.audit_log` (`action = 'permanently_deleted'`) and deletes `public.resources` (cascading revisions, files, interactions, and search documents).
  - Iterates over returned `[]repository.StorageObjectRef` using a detached bounded context (`cleanupCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 10*time.Second)` so client disconnects post-commit do not abort blob cleanup):
    - Maps `"clean"` -> `storage.BucketClean` and `"quarantine"` -> `storage.BucketQuarantine` via `bucketForStorageState` (skipping `"deleted"` or empty keys).
    - Calls `s.storage.DeleteObject(cleanupCtx, bucket, ref.ObjectKey)`, treating `storage.ErrObjectNotFound` as idempotent success.

## DB Tables & Columns Touched
- Delegates all SQL operations to `ModerationRepository` (`services/moderation-search/internal/repository/moderation_repo.go`):
  - `public.moderation_queue` (view: `resource_id`, `course_id`, `pending_since`, `escalation_at`)
  - `public.resources` (`id`, `uploader_id`, `offering_id`, `resource_type_id`, `title`, `description`, `status`, `current_revision_id`, `pending_since`, `published_at`, `updated_at`)
  - `public.resource_revisions`, `public.resource_files` (`id`, `revision_id`, `slot`, `original_name`, `byte_size`, `storage_provider`, `storage_container`, `object_key`, `storage_state`, `detected_format`, `sha256`, `antivirus_result`, `check_status`, `extracted_text`, `extracted_pages`, `duplicate_of_file_id`)
  - `public.resource_tags`, `public.tags`, `public.resource_duplicate_flags`, `public.resource_reports`
  - `public.audit_log` (`id`, `actor_id`, `entity_type`, `entity_id`, `action`, `reason`, `details`, `created_at`)
  - `public.moderator_scopes`, `public.programme_courses`, `public.course_offerings`, `public.courses`, `public.schools`, `public.terms`, `public.instructors`, `public.resource_types`, `public.profile_directory`, `public.platform_settings`
  - Trigger side-effects: `public.event_outbox`, `public.resource_search_documents`
  - SQL helpers: `app_private.review_resource(uuid, uuid, text, text)`, `app_private.can_moderate_course(uuid, uuid)`.
- Deletes objects in `storage.BucketQuarantine` and `storage.BucketClean` via `storage.Client`.

## Error Handling
- Role checks return `*db.AppError` (`403 forbidden`) before any repository call.
- Validation failures (`uuid.Nil`, invalid `decision`, missing required `reason`, `reason > 500` runes) return `*db.AppError` (`422 validation_error`).
- Repository `*db.AppError` values (`403 forbidden` on scope/self-approval/escalation, `404 not_found`, `409 conflict`, `422 validation_error`, `503 service_unavailable`) propagate unchanged.
- Post-commit `storage.DeleteObject` failures (other than `storage.ErrObjectNotFound`) log `s.logger.Warn` (`resource_id`, `object_key`, `bucket`, `error`) without failing the HTTP response, because the database row and `audit_log` entry are already committed (`ADM3`).

## Config / Env Vars
- None directly; receives `storage.Client` configured at startup (`STORAGE_*`) and defaults `logger` to `slog.Default()` if `nil`.

## Test Notes
- Pure unit tests (`moderation_service_test.go`) with mock `ModerationRepository` and mock `storage.Client`:
  - Inactive or student-only `Actor` receives `403 forbidden` on all 6 methods without invoking `repo`.
  - Non-admin `moderator` receives `403 forbidden` on `ListEscalatedQueue`, `ListHiddenResources`, and `PermanentlyDeleteResource`, while `administrator` passes `isAdmin = true` to `ListQueue` and `GetModerationDetail`.
  - `GetModerationDetail`, `ReviewResource`, and `PermanentlyDeleteResource` reject `uuid.Nil` with `422`.
  - `ReviewResource` normalizes `" PUBLISHED "` -> `"published"`, rejects `"deleted"` (`422`), rejects `changes_requested` and `rejected` with nil/blank `Reason` (`422`), rejects `> 500`-rune reasons (`422`), and accepts `hidden`/`archived` without a reason.
  - `ListQueue`, `ListEscalatedQueue`, `ListHiddenResources`, and `GetModerationDetail` clamp `limit`/`offset` and normalize `nil` slices to `[]`.
  - `PermanentlyDeleteResource` rejects blank or `> 500`-rune `reason` (`422`), deletes `clean` and `quarantine` objects while skipping `"deleted"` refs, treats `storage.ErrObjectNotFound` as success, and succeeds with a warning log when `DeleteObject` returns a transient error.
