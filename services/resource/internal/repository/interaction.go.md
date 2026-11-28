# `services/resource/internal/repository/interaction.go`

## Purpose
PostgreSQL persistence repository for student interactions on published academic resources (`RES2-6`, `MOD5`, `SEC6`, `20261125000500`): idempotent bookmarking and paginated bookmark listing, reversible helpful voting, duplicate-safe resource reporting (including database-triggered automatic hiding and search-index removal once the distinct report threshold is reached), and clean-file download audit records.

**Architectural & Contradiction Reconciliation**:
- **Consolidation with `services/resource/internal/repository/interaction_repo.go`**:
  - In `blueprint/CHECKLIST.md` and `services/resource/cmd/server/main.go.md`, this repository lives in `services/resource/internal/repository/interaction_repo.go` (`InteractionRepo`, `InteractionRepository`, `BookmarkItem`, `HelpfulVoteResult`, `ReportResult`, `DownloadableFileRef`, `DownloadRecord`).
  - Retaining both `interaction.go` and `interaction_repo.go` in Go `package repository` would cause duplicate type/constructor declarations; keep `interaction_repo.go` as the single implementation (or keep `interaction.go` strictly synchronized with this exact contract if `interaction.go` is chosen as the filename).
- **Fixes 6 contradictions from the earlier thin stub**:
  1. **Idempotent bookmarks & helpful votes (`handler/interaction.go.md`, `interaction_repo.go.md`)**: Replaces `error`-only returns and the incorrect claim that duplicate votes return `409 Conflict`. Both `AddBookmark` (`PUT`) and `AddHelpfulVote` (`PUT`) use `ON CONFLICT (user_id, resource_id) DO NOTHING`; `AddBookmark` returns `(bool, error)` and `AddHelpfulVote` / `RemoveHelpfulVote` return `(HelpfulVoteResult, error)` with live recounted `HelpfulCount` and `HasVoted`.
  2. **Strict duplicate report conflict (`RES6`, `MOD5`, `20261125000500`)**: Renames `ReportResource` to `CreateReport(ctx, userID, resourceID, reason) (ReportResult, error)`. Unlike bookmarks/votes, `CreateReport` does **not** use `ON CONFLICT DO NOTHING`, so a second report from the same student raises SQLSTATE `23505` on `resource_reports_pkey` (`409 conflict`). Reads `status = 'hidden'` after insert to return `ReportResult.AutoHidden`.
  3. **Canonical `ListBookmarks` signature & DTO (`interaction_repo.go.md`, `RES4`, `PER4`)**: Replaces `(page, perPage int) ([]*model.Resource, int, error)` with `(limit, offset int) ([]BookmarkItem, int64, error)`, returning `BookmarkItem` rows joined with `resources`, `course_offerings`, `courses`, `resource_types`, `resource_revisions`, and `helpful_votes` filtered by `r.status = 'published'`.
  4. **Canonical `CreateDownloadRecord` signature & clean-file verification (`RES2`, `RES3`, `CHK7`, `20261125000500`)**: Replaces `RecordDownload(ctx, userID, fileID) error` with `CreateDownloadRecord(ctx, userID, fileID uuid.UUID, ttl time.Duration) (DownloadableFileRef, DownloadRecord, error)`, enforcing `0 < ttl <= 5*time.Minute` (matching `public.resource_downloads` CHECK constraint) and returning `DownloadableFileRef` (`ResourceID`, `OriginalName`, `DetectedFormat`, `StorageProvider`, `StorageContainer`, `ObjectKey`) so `ResourceService` verifies `fileRef.ResourceID == resourceID` and presigns `BucketClean`.
  5. **Correct trigger error mapping (`20261125000500`, `db/postgres.go.md`)**: `require_visible_interaction` and `require_downloadable_file` raise SQLSTATE `42501` with `"Verified complete profile required"` (`403 forbidden`) or `"Resource is unavailable"` / `"File is unavailable"` (`404 not_found`, hiding unpublished/hidden/quarantined resources).
  6. **Uses `*db.Pool` (`services/pkg/db/postgres.go`)**: Executes inside `WithTx` / `WithReadTx` and maps PostgreSQL errors via `db.MapPGError` instead of deprecated `pkg/errors`.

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
*(Canonical declarations shared with / defined in `services/resource/internal/repository/interaction_repo.go` — do not duplicate both files in `package repository`.)*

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
func (r *InteractionRepo) AddBookmark(ctx context.Context, userID, resourceID uuid.UUID) (bool, error)
func (r *InteractionRepo) RemoveBookmark(ctx context.Context, userID, resourceID uuid.UUID) (bool, error)
func (r *InteractionRepo) ListBookmarks(ctx context.Context, userID uuid.UUID, limit, offset int) ([]BookmarkItem, int64, error)
func (r *InteractionRepo) AddHelpfulVote(ctx context.Context, userID, resourceID uuid.UUID) (HelpfulVoteResult, error)
func (r *InteractionRepo) RemoveHelpfulVote(ctx context.Context, userID, resourceID uuid.UUID) (HelpfulVoteResult, error)
func (r *InteractionRepo) CreateReport(ctx context.Context, userID, resourceID uuid.UUID, reason string) (ReportResult, error)
func (r *InteractionRepo) CreateDownloadRecord(ctx context.Context, userID, fileID uuid.UUID, ttl time.Duration) (DownloadableFileRef, DownloadRecord, error)
```

Internal helpers:
```go
func countHelpfulVotes(ctx context.Context, q db.Querier, resourceID uuid.UUID) (int64, error)
```

## Connections to Other Files
- Uses `db.Pool` (`WithTx`, `WithReadTx`, `MapPGError`) from `services/pkg/db/postgres.go`.
- Canonical twin / target of consolidation: `services/resource/internal/repository/interaction_repo.go`.
- Consumed by `services/resource/internal/service/resource_service.go`, which backs `services/resource/internal/handler/interaction.go`, `services/resource/internal/handler/resource.go`, and `services/resource/internal/handler/download.go`.
- Constructed in `services/resource/cmd/server/main.go`.
- Relies on database triggers in `supabase/migrations/20261125000500_create_student_interactions.sql`, `20261125000600_create_notifications.sql`, and `20261125000700_create_search.sql`.

## Endpoints / Logic Owned
*(Repository layer — owns no HTTP routes directly; executes transactional SQL.)*
- **`AddBookmark` / `RemoveBookmark` / `ListBookmarks` (`RES4`)**:
  - `AddBookmark`: inside `WithTx`, runs `INSERT INTO public.bookmarks (user_id, resource_id) VALUES ($1, $2) ON CONFLICT (user_id, resource_id) DO NOTHING`. Trigger `bookmarks_visible` (`app_private.require_visible_interaction()`) verifies `is_active_student(user_id)` and locks `public.resources WHERE id = $2 AND status = 'published' FOR UPDATE`. Returns `cmdTag.RowsAffected() == 1`.
  - `RemoveBookmark`: inside `WithTx`, runs `DELETE FROM public.bookmarks WHERE user_id = $1 AND resource_id = $2`, returning `cmdTag.RowsAffected() > 0`.
  - `ListBookmarks`: inside `WithReadTx`, joins `public.bookmarks b` with `public.resources r`, `public.course_offerings o`, `public.courses c`, `public.resource_types rt`, `public.resource_revisions v` (`r.current_revision_id`) filtered by `b.user_id = $1 AND r.status = 'published'`, counting `helpful_votes` and `count(*) OVER()`, ordered by `b.created_at DESC, r.id DESC`.
- **`AddHelpfulVote` / `RemoveHelpfulVote` (`RES5`)**:
  - `AddHelpfulVote`: inside `WithTx`, executes `INSERT INTO public.helpful_votes (user_id, resource_id) VALUES ($1, $2) ON CONFLICT (user_id, resource_id) DO NOTHING` (trigger `helpful_votes_visible` validates active student + published resource) and returns updated `HelpfulVoteResult{ResourceID, HelpfulCount, HasVoted: true}`.
  - `RemoveHelpfulVote`: inside `WithTx`, verifies `SELECT 1 FROM public.resources WHERE id = $1 AND status = 'published' FOR SHARE` (`404 not_found` otherwise), executes `DELETE FROM public.helpful_votes WHERE user_id = $1 AND resource_id = $2`, recounts votes, and returns `HelpfulVoteResult{ResourceID, HelpfulCount, HasVoted: false}`.
- **`CreateReport` (`RES6`, `MOD5`)**:
  - Inside `WithTx`, inserts `INSERT INTO public.resource_reports (user_id, resource_id, reason) VALUES ($1, $2, $3)`.
  - `resource_reports_visible` locks the resource row `FOR UPDATE` and validates active student + `published` status.
  - `resource_reports_auto_hide` checks `count(*) >= platform_settings.report_hide_threshold` (default `3`), sets `resources.status = 'hidden'`, and writes `public.audit_log (entity_type='resource', action='hidden', reason='Distinct report threshold reached')`, which triggers `resources_search` (search index removal) and `resources_outbox` (`resource.status_changed`) atomically.
  - Queries `SELECT status = 'hidden' FROM public.resources WHERE id = $1` to populate `ReportResult.AutoHidden`.
- **`CreateDownloadRecord` (`RES2`, `RES3`, `CHK7`)**:
  - Validates `ttl > 0 && ttl <= 5*time.Minute` before issuing SQL.
  - Inside `WithTx`, inserts `INSERT INTO public.resource_downloads (user_id, file_id, expires_at) VALUES ($1, $2, now() + $3::interval) RETURNING id, created_at, expires_at` (`resource_downloads_available` trigger verifies `is_active_student` and locks `resource_files` joined to `resources` where `r.current_revision_id = f.revision_id AND r.status = 'published' AND f.storage_state = 'clean' AND f.check_status = 'passed'`), and selects `DownloadableFileRef` in the same transaction.

## DB Tables & Columns Touched
- Reads/writes `public.bookmarks` (`user_id`, `resource_id`, `created_at`).
- Reads/writes `public.helpful_votes` (`user_id`, `resource_id`, `created_at`).
- Reads/writes `public.resource_reports` (`user_id`, `resource_id`, `reason`, `created_at`).
- Reads/writes `public.resource_downloads` (`id`, `user_id`, `file_id`, `created_at`, `expires_at`).
- Reads `public.resources` (`id`, `status`, `title`, `offering_id`, `resource_type_id`, `current_revision_id`, `published_at`), `public.resource_revisions` (`id`, `resource_id`, `content_kind`), `public.resource_files` (`id`, `revision_id`, `original_name`, `detected_format`, `byte_size`, `storage_provider`, `storage_container`, `object_key`, `storage_state`, `check_status`), `public.course_offerings`, `public.courses`, `public.resource_types`, `public.platform_settings` (`report_hide_threshold`).
- Triggers write `public.audit_log`, `public.resource_search_documents`, and `public.event_outbox`.

## Error Handling
- Maps PostgreSQL errors via `db.MapPGError(err)`:
  - `42501` `"Verified complete profile required"` -> `403 forbidden`
  - `42501` `"Resource is unavailable"` / `"File is unavailable"` -> `404 not_found`
  - `23505` (`resource_reports_pkey`) -> `409 conflict` (`"You have already reported this resource"`)
  - `23514` (blank report reason, `expires_at` > 5m) -> `422 validation_error`
  - `40001` / `40P01` -> `503 service_unavailable` (`Retryable: true`)

## Config / Env Vars
- None directly; receives `ttl` (`DOWNLOAD_URL_TTL` `<= 5m`) from `ResourceService` and uses `*db.Pool`.

## Test Notes
- Integration tests against disposable PostgreSQL 17.12 (`supabase/migrations/20261125000100`–`20261125001200`):
  - `AddBookmark` / `RemoveBookmark` and `AddHelpfulVote` / `RemoveHelpfulVote` are idempotent on `published` resources and return `404` on `draft` / `hidden` resources.
  - `ListBookmarks` omits resources that later become `hidden` or `archived` and returns `[]BookmarkItem{}` when empty.
  - `CreateReport` returns `409` on a duplicate report by the same `user_id`; on the 3rd distinct report, `AutoHidden == true`, `resources.status == 'hidden'`, `resource_search_documents` row is deleted, and `audit_log` + `event_outbox` rows are committed atomically.
  - `CreateDownloadRecord` rejects `ttl > 5m`, `quarantine` files, and superseded revision files (`404`).
