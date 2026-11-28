# `services/resource/internal/repository/interaction_repo.go`

## Purpose
Encapsulates PostgreSQL persistence for student interactions on published resources (`RES2-6`, `MOD5`, `20261125000500`): bookmarks, reversible helpful votes, duplicate-safe distinct reports (including database-triggered automatic hiding and search-document removal on reaching the report threshold), and clean-file download audit records.

## Imports
- `context`
- `errors`
- `fmt`
- `net/http`
- `time`
- `github.com/google/uuid`
- `github.com/jackc/pgx/v5`
- `github.com/jackc/pgx/v5/pgtype`
- `github.com/nustverse/nustverse/services/pkg/db`

## Exports
```go
package repository

type BookmarkItem struct {
	ResourceID       uuid.UUID `json:"resource_id"`
	Title            string    `json:"title"`
	CourseCode       string    `json:"course_code"`
	CourseTitle      string    `json:"course_title"`
	ResourceTypeName string    `json:"resource_type_name"`
	ContentKind      string    `json:"content_kind"`
	HelpfulCount     int64     `json:"helpful_count"`
	PublishedAt      time.Time `json:"published_at"`
	BookmarkedAt     time.Time `json:"bookmarked_at"`
}

type HelpfulVoteResult struct {
	ResourceID   uuid.UUID `json:"resource_id"`
	HelpfulCount int64     `json:"helpful_count"`
	HasVoted     bool      `json:"has_voted_helpful"`
}

type ReportResult struct {
	ResourceID uuid.UUID `json:"resource_id"`
	Reported   bool      `json:"reported"`
	AutoHidden bool      `json:"auto_hidden"`
}

type DownloadableFileRef struct {
	FileID           uuid.UUID
	ResourceID       uuid.UUID
	RevisionID       uuid.UUID
	OriginalName     string
	DetectedFormat   string
	ByteSize         int64
	StorageProvider  string
	StorageContainer string
	ObjectKey        string
}

type DownloadRecord struct {
	DownloadID uuid.UUID
	CreatedAt  time.Time
	ExpiresAt  time.Time
}

type InteractionRepository interface {
	AddBookmark(ctx context.Context, userID, resourceID uuid.UUID) (bool, error)
	RemoveBookmark(ctx context.Context, userID, resourceID uuid.UUID) (bool, error)
	ListBookmarks(ctx context.Context, userID uuid.UUID, limit, offset int) ([]BookmarkItem, int64, error)
	AddHelpfulVote(ctx context.Context, userID, resourceID uuid.UUID) (HelpfulVoteResult, error)
	RemoveHelpfulVote(ctx context.Context, userID, resourceID uuid.UUID) (HelpfulVoteResult, error)
	CreateReport(ctx context.Context, userID, resourceID uuid.UUID, reason string) (ReportResult, error)
	CreateDownloadRecord(ctx context.Context, userID, fileID uuid.UUID, ttl time.Duration) (DownloadableFileRef, DownloadRecord, error)
}

type InteractionRepo struct {
	pool *db.Pool
}

func NewInteractionRepo(pool *db.Pool) *InteractionRepo
```

Internal helpers:
```go
func countHelpfulVotes(ctx context.Context, q db.Querier, resourceID uuid.UUID) (int64, error)
```

## Connections to Other Files
- Uses `db.Pool` (`WithTx`, `WithReadTx`, `MapPGError`, `db.Querier`, `*db.AppError`) from `services/pkg/db/postgres.go`.
- Constructed in `services/resource/cmd/server/main.go`.
- Consumed by `services/resource/internal/service/resource_service.go` (`ResourceService`), which backs `services/resource/internal/handler/interaction.go` and `services/resource/internal/handler/resource.go`.
- Relies on database triggers defined in `supabase/migrations/20261125000500_create_student_interactions.sql` (`bookmarks_visible`, `helpful_votes_visible`, `resource_reports_visible`, `resource_reports_auto_hide`, `resource_downloads_available`), `20261125000600_create_notifications.sql` (`resources_outbox`), and `20261125000700_create_search.sql` (`resources_search`).

## Endpoints / Logic Owned
*(Repository layer — exposes no HTTP routes directly; implements all 7 `InteractionRepository` persistence operations.)*

- **Bookmarks (`AddBookmark`, `RemoveBookmark`, `ListBookmarks`, `RES4`, `PER4`)**:
  - `AddBookmark`: executes `INSERT INTO public.bookmarks (user_id, resource_id) VALUES ($1, $2) ON CONFLICT (user_id, resource_id) DO NOTHING` inside `WithTx`. The `BEFORE INSERT` trigger `bookmarks_visible` (`app_private.require_visible_interaction`) fires prior to conflict handling, locking `public.resources WHERE id = $2 AND status = 'published' FOR UPDATE` and verifying `app_private.is_active_student(user_id)`. Returns `created = cmdTag.RowsAffected() == 1` (idempotent `PUT`).
  - `RemoveBookmark`: executes `DELETE FROM public.bookmarks WHERE user_id = $1 AND resource_id = $2` inside `WithTx`, returning `removed = cmdTag.RowsAffected() > 0` (idempotent `DELETE`).
  - `ListBookmarks`: runs inside `WithReadTx` (single snapshot so count and rows agree even when `offset >= total`):
    1. Queries total count:
       ```sql
       SELECT count(*)
       FROM public.bookmarks b
       JOIN public.resources r ON r.id = b.resource_id
       WHERE b.user_id = $1 AND r.status = 'published';
       ```
    2. Queries paginated rows joining `public.bookmarks b` -> `public.resources r` -> `public.course_offerings o` -> `public.courses c` -> `public.resource_types rt` -> `public.resource_revisions v` (`v.id = r.current_revision_id`) with `WHERE b.user_id = $1 AND r.status = 'published'`, computing `helpful_count` via `(SELECT count(*) FROM public.helpful_votes hv WHERE hv.resource_id = r.id)`, ordered by `b.created_at DESC, r.id DESC` with `LIMIT $2 OFFSET $3`. Normalizes empty slice to `[]BookmarkItem{}`.
- **Helpful Votes (`AddHelpfulVote`, `RemoveHelpfulVote`, `RES5`)**:
  - `AddHelpfulVote`: inside `WithTx`, executes `INSERT INTO public.helpful_votes (user_id, resource_id) VALUES ($1, $2) ON CONFLICT (user_id, resource_id) DO NOTHING` (`helpful_votes_visible` trigger validates active student and published resource), then calls `countHelpfulVotes(ctx, tx, resourceID)`, returning `HelpfulVoteResult{ResourceID: resourceID, HelpfulCount: count, HasVoted: true}`.
  - `RemoveHelpfulVote`: inside `WithTx`, verifies the resource exists and is `published`:
    ```sql
    SELECT 1 FROM public.resources WHERE id = $1 AND status = 'published' FOR SHARE;
    ```
    (`pgx.ErrNoRows` maps via `db.MapPGError` to `404 not_found`), executes `DELETE FROM public.helpful_votes WHERE user_id = $1 AND resource_id = $2`, and calls `countHelpfulVotes(ctx, tx, resourceID)`, returning `HelpfulVoteResult{ResourceID: resourceID, HelpfulCount: count, HasVoted: false}`.
- **Distinct Reports & Threshold Auto-Hide (`CreateReport`, `RES6`, `MOD5`)**:
  - Executes inside `WithTx`:
    ```sql
    INSERT INTO public.resource_reports (user_id, resource_id, reason)
    VALUES ($1, $2, $3);
    ```
  - Does NOT use `ON CONFLICT DO NOTHING` so duplicate reports by the same student raise SQLSTATE `23505` on `resource_reports_pkey` (`RES6`: one report per user per resource).
  - `resource_reports_visible` trigger serializes concurrent reports on the resource row (`FOR UPDATE`) and ensures `status = 'published'`.
  - `resource_reports_auto_hide` `AFTER INSERT` trigger checks `count(*) >= platform_settings.report_hide_threshold` (default `3` per `MOD5`), updates `public.resources.status = 'hidden'`, and inserts `public.audit_log (entity_type = 'resource', entity_id = NEW.resource_id, action = 'hidden', reason = 'Distinct report threshold reached')`. Updating `resources.status` fires `resources_search` (removing the resource from `public.resource_search_documents`) and `resources_outbox` (inserting `resource.status_changed` into `public.event_outbox`) in the same transaction.
  - Queries `SELECT status = 'hidden' FROM public.resources WHERE id = $1` before commit to populate `ReportResult{ResourceID: resourceID, Reported: true, AutoHidden: autoHidden}`.
- **Clean-File Download Audit (`CreateDownloadRecord`, `RES2`, `CHK7`, `SEC5`)**:
  - Validates `ttl > 0 && ttl <= 5*time.Minute` before querying DB (matching `resource_downloads` CHECK `expires_at > created_at AND expires_at <= created_at + interval '5 minutes'`); returns `*db.AppError` (`422 validation_error`) if out of range.
  - Inside `WithTx`, binds `pgtype.Interval{Microseconds: ttl.Microseconds(), Valid: true}` and executes:
    ```sql
    INSERT INTO public.resource_downloads (user_id, file_id, expires_at)
    VALUES ($1, $2, now() + $3::interval)
    RETURNING id, created_at, expires_at;
    ```
    Trigger `resource_downloads_available` (`app_private.require_downloadable_file`) verifies `app_private.is_active_student(user_id)` and locks `public.resource_files f` joined to `public.resources r ON r.current_revision_id = f.revision_id` `FOR SHARE OF r, f` where `r.status = 'published' AND f.storage_state = 'clean' AND f.check_status = 'passed'`.
  - In the same transaction, loads `DownloadableFileRef` by joining `public.resource_files f` -> `public.resource_revisions v ON v.id = f.revision_id` (`f.id`, `v.resource_id`, `f.revision_id`, `f.original_name`, `f.detected_format`, `f.byte_size`, `f.storage_provider`, `f.storage_container`, `f.object_key`) so `ResourceService` can validate `fileRef.ResourceID == resourceID` and presign against `storage.BucketClean`. (`f.detected_format` is guaranteed non-NULL by `20261125000300` CHECK when `f.check_status = 'passed'`.)

## DB Tables & Columns Touched
- Reads/writes `public.bookmarks` (`user_id`, `resource_id`, `created_at`), `public.helpful_votes` (`user_id`, `resource_id`, `created_at`), `public.resource_reports` (`user_id`, `resource_id`, `reason`, `created_at`), `public.resource_downloads` (`id`, `user_id`, `file_id`, `created_at`, `expires_at`).
- Reads `public.resources` (`id`, `status`, `title`, `offering_id`, `resource_type_id`, `current_revision_id`, `published_at`), `public.resource_revisions` (`id`, `resource_id`, `content_kind`), `public.resource_files` (`id`, `revision_id`, `original_name`, `detected_format`, `byte_size`, `storage_provider`, `storage_container`, `object_key`, `storage_state`, `check_status`), `public.course_offerings` (`id`, `course_id`), `public.courses` (`id`, `code`, `title`), `public.resource_types` (`id`, `name`), `public.platform_settings` (`report_hide_threshold`).
- Indirectly triggers `app_private.require_visible_interaction()`, `app_private.hide_after_reports()`, `app_private.require_downloadable_file()`, `app_private.refresh_affected_search()`, and `app_private.enqueue_workflow_event()` (writing to `public.audit_log`, `public.resource_search_documents`, and `public.event_outbox`).

## Error Handling
- Invalid `ttl <= 0 || ttl > 5*time.Minute` in `CreateDownloadRecord` returns `&db.AppError{HTTPStatus: http.StatusUnprocessableEntity, Code: "validation_error", Message: "Invalid download TTL"}` without querying PostgreSQL.
- Maps PostgreSQL errors via `db.MapPGError(err)`:
  - `pgx.ErrNoRows` (e.g., `RemoveHelpfulVote` on missing/unpublished resource) -> `404 not_found`
  - `42501`:
    - `"Verified complete profile required"` -> `403 forbidden`
    - `"Resource is unavailable"` / `"File is unavailable"` -> `404 not_found` (hides existence of unpublished/hidden/quarantined resources or files from students)
  - `23505` (`resource_reports_pkey`) -> `409 conflict` (`"You have already reported this resource"`)
  - `23514` (`resource_reports` blank reason, `resource_downloads` TTL check) -> `422 validation_error`
  - `40001` / `40P01` -> `503 service_unavailable` (`Retryable: true`).
- Returns non-nil `[]BookmarkItem{}` on zero rows so JSON marshals `[]` instead of `null`.

## Config / Env Vars
- None directly; receives `*db.Pool` configured at startup (`services/resource/cmd/server/main.go`) and `ttl` from `config.StorageConfig.DownloadURLTTL`.

## Test Notes
- Integration tests (`interaction_repo_test.go`) against disposable PostgreSQL 17.12 (`supabase/migrations/20261125000100`–`20261125001200`):
  - `AddBookmark` / `RemoveBookmark` are idempotent on a `published` resource and return `404` on a `draft` or `hidden` resource.
  - `ListBookmarks` automatically excludes resources that later transition to `hidden` or `archived`, and returns accurate `total` even when `offset >= total`.
  - `AddHelpfulVote` / `RemoveHelpfulVote` increment and decrement `HelpfulCount` reversibly without creating duplicate rows, and return `404` for unpublished resources.
  - `CreateReport` rejects a second report from the same `user_id` (`409`); the 3rd distinct `user_id` report transitions `resources.status` to `hidden`, deletes the row from `resource_search_documents`, inserts an `audit_log` entry, and writes `resource.status_changed` to `event_outbox` atomically.
  - `CreateDownloadRecord` rejects `ttl <= 0` or `ttl > 5m` (`422`), succeeds for `published` + `clean` + `passed` files, and returns `404` for `quarantine` or superseded revision files.
