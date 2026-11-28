# `services/resource/internal/repository/file.go`

## Purpose
PostgreSQL read/lookup repository within `services/resource` for `public.resource_files`, `public.upload_sessions`, `public.file_check_jobs`, and `public.file_hash_claims` (`UPL2`, `UPL4`, `CHK3`, `CHK6`, `CHK7`, `20261125000300_create_resource_uploads.sql`). Provides check-job status inspection, revision file metadata queries, and read-only duplicate-hash lookups for resource service operations.

**Architectural & Contradiction Reconciliation**:
- **Service boundary reconciliation (`services/resource` vs `services/worker-file-check`)**:
  - In the expanded canonical blueprint:
    1. `services/resource/cmd/server/main.go` consolidates upload sessions, file completion, and resource reads into **`services/resource/internal/repository/resource_repo.go`** (`ResourceRepo`) and **`services/resource/internal/repository/interaction_repo.go`** (`InteractionRepo`).
    2. All asynchronous worker mutations (`ClaimJob`, `ExtendLease`, `MarkRevisionPassed`, `RejectRevision`, `RequeueJob`, `MarkCheckFailed`) belong strictly to the separate `worker-file-check` module in **`services/worker-file-check/internal/repository/check_repo.go`** (`CheckRepo`).
  - Accordingly, `services/resource/internal/repository/file.go` MUST **NOT** expose `UpdateCheckJobState` or mutate `file_check_jobs.state` from the HTTP API service. If `file.go` is retained inside `services/resource/internal/repository/` (as wired in legacy `blueprint/services/resource/cmd/main.go.md`), it owns read/inspection queries over `file_check_jobs`, `resource_files`, `upload_sessions`, and `file_hash_claims`.
- **Fixes 4 contradictions from the earlier thin stub (`20261125000300_create_resource_uploads.sql`)**:
  1. **Exact `file_check_jobs` schema (`last_error`, NOT `fail_reason`; `state IN ('queued','running','succeeded','failed')`, NOT `"Check failed"`)**: Migration `20261125000300` defines `public.file_check_jobs` with columns `id`, `revision_id`, `state`, `attempts`, `available_at`, `lease_until`, `last_error`, `completed_at`, `created_at`. (`'check_failed'` is a status on `public.resources.status`, while `file_check_jobs.state` uses `'failed'`.)
  2. **Exact `file_hash_claims` schema (`sha256`, `file_id`, `claimed_at`)**: Replaces non-existent `DuplicateClaim` / `duplicate_claims` references with `HashClaim` joining `public.file_hash_claims` -> `public.resource_files` -> `public.resource_revisions` -> `public.resources` (maintained automatically by `app_private.sync_hash_claim` trigger).
  3. **Uses `services/pkg/db` (`*db.Pool`, `WithReadTx`, `MapPGError`)**: Replaces bare `*pgxpool.Pool` and `model.*` stubs.
  4. **Never leaks `object_key` / `storage_container` to HTTP responses (`SEC5`, `CHK7`)**: Marks internal storage locator fields with `json:"-"` on view structs and restricts `GetHashClaim` details to non-sensitive resource references.

## Imports
- `context`
- `errors`
- `net/http`
- `time`
- `github.com/google/uuid`
- `github.com/jackc/pgx/v5`
- `github.com/nustverse/nustverse/services/pkg/db`

## Exports
```go
package repository

type CheckJob struct {
	ID          uuid.UUID  `json:"id"`
	RevisionID  uuid.UUID  `json:"revision_id"`
	State       string     `json:"state"` // "queued" | "running" | "succeeded" | "failed"
	Attempts    int16      `json:"attempts"`
	AvailableAt time.Time  `json:"available_at"`
	LeaseUntil  *time.Time `json:"lease_until,omitempty"`
	LastError   *string    `json:"last_error,omitempty"`
	CompletedAt *time.Time `json:"completed_at,omitempty"`
	CreatedAt   time.Time  `json:"created_at"`
}

type HashClaim struct {
	SHA256         string    `json:"sha256"`
	FileID         uuid.UUID `json:"file_id"`
	RevisionID     uuid.UUID `json:"revision_id"`
	ResourceID     uuid.UUID `json:"resource_id"`
	ResourceTitle  *string   `json:"resource_title,omitempty"`
	ResourceStatus string    `json:"resource_status"`
	ClaimedAt      time.Time `json:"claimed_at"`
}

type FileMetadata struct {
	ID                uuid.UUID  `json:"id"`
	RevisionID        uuid.UUID  `json:"revision_id"`
	Slot              int16      `json:"slot"`
	OriginalName      string     `json:"original_name"`
	ByteSize          int64      `json:"byte_size"`
	StorageProvider   string     `json:"-"`
	StorageContainer  string     `json:"-"`
	ObjectKey         string     `json:"-"`
	StorageState      string     `json:"storage_state"`
	UploadCompletedAt *time.Time `json:"upload_completed_at,omitempty"`
	DetectedFormat    *string    `json:"detected_format,omitempty"`
	SHA256            *string    `json:"sha256,omitempty"`
	AntivirusResult   string     `json:"antivirus_result"`
	CheckStatus       string     `json:"check_status"`
	ExtractedPages    int16      `json:"extracted_pages"`
	DuplicateOfFileID *uuid.UUID `json:"duplicate_of_file_id,omitempty"`
	CreatedAt         time.Time  `json:"created_at"`
}

type FileRepository interface {
	GetCheckJob(ctx context.Context, jobID uuid.UUID) (CheckJob, error)
	GetCheckJobByRevision(ctx context.Context, revisionID uuid.UUID) (CheckJob, error)
	GetFileByID(ctx context.Context, fileID uuid.UUID) (FileMetadata, error)
	ListFilesByRevision(ctx context.Context, revisionID uuid.UUID) ([]FileMetadata, error)
	GetHashClaim(ctx context.Context, sha256Hash string) (*HashClaim, error)
}

type FileRepo struct {
	pool *db.Pool
}

func NewFileRepository(pool *db.Pool) *FileRepo
func (r *FileRepo) GetCheckJob(ctx context.Context, jobID uuid.UUID) (CheckJob, error)
func (r *FileRepo) GetCheckJobByRevision(ctx context.Context, revisionID uuid.UUID) (CheckJob, error)
func (r *FileRepo) GetFileByID(ctx context.Context, fileID uuid.UUID) (FileMetadata, error)
func (r *FileRepo) ListFilesByRevision(ctx context.Context, revisionID uuid.UUID) ([]FileMetadata, error)
func (r *FileRepo) GetHashClaim(ctx context.Context, sha256Hash string) (*HashClaim, error)
```

## Connections to Other Files
- Uses `db.Pool` (`WithReadTx`, `MapPGError`) from `services/pkg/db/postgres.go`.
- Coexists in `services/resource/internal/repository/` alongside `resource_repo.go` (which owns write mutations for `resource_files` and `upload_sessions`) and `interaction_repo.go`.
- Wired in `services/resource/cmd/main.go` when split repository mode is used (`NewFileRepository(pool)`); superseded by `ResourceRepo` in consolidated `services/resource/cmd/server/main.go`.
- Worker-side `file_check_jobs` and `file_hash_claims` mutations live separately in `services/worker-file-check/internal/repository/check_repo.go` (`CheckRepo`).

## Endpoints / Logic Owned
*(Repository layer — owns no HTTP routes directly; executes read-only PostgreSQL queries.)*

- **`GetCheckJob` / `GetCheckJobByRevision` (`CHK6`, `UPL5`)**:
  - Executes inside `r.pool.WithReadTx`:
    ```sql
    SELECT id, revision_id, state, attempts, available_at, lease_until, last_error, completed_at, created_at
    FROM public.file_check_jobs
    WHERE id = $1 -- (or WHERE revision_id = $1)
    ```
  - Maps `pgx.ErrNoRows` -> `404 not_found`.
- **`GetFileByID` / `ListFilesByRevision` (`UPL2`, `CHK1`)**:
  - Queries `public.resource_files` (`id`, `revision_id`, `slot`, `original_name`, `byte_size`, `storage_provider`, `storage_container`, `object_key`, `storage_state`, `upload_completed_at`, `detected_format`, `sha256`, `antivirus_result`, `check_status`, `extracted_pages`, `duplicate_of_file_id`, `created_at`), ordering `ListFilesByRevision` by `slot ASC`.
  - Initializes `[]FileMetadata{}` (never `nil`).
- **`GetHashClaim` (`CHK3`)**:
  - Validates `sha256Hash` is normalized lowercase 64-char hex before querying (returning `422 validation_error` otherwise).
  - Executes inside `r.pool.WithReadTx`:
    ```sql
    SELECT c.sha256, c.file_id, f.revision_id, r.id AS resource_id,
           r.title AS resource_title, r.status AS resource_status, c.claimed_at
    FROM public.file_hash_claims c
    JOIN public.resource_files f ON f.id = c.file_id
    JOIN public.resource_revisions v ON v.id = f.revision_id
    JOIN public.resources r ON r.id = v.resource_id
    WHERE c.sha256 = $1
    ```
  - Returns `(nil, nil)` on `pgx.ErrNoRows` (no active clean claim exists); otherwise returns `&HashClaim{...}`.
  - Note: actual concurrency-safe duplicate arbitration during scanning relies on the PostgreSQL `PRIMARY KEY (sha256)` constraint on `public.file_hash_claims` inside `worker-file-check/internal/repository/check_repo.go`, not on a non-atomic pre-check alone (`20261125000300`: *"The SHA primary key arbitrates concurrent claims without a race-prone lookup first"*).

## DB Tables & Columns Touched
- `public.file_check_jobs` (`id`, `revision_id`, `state`, `attempts`, `available_at`, `lease_until`, `last_error`, `completed_at`, `created_at`) — `SELECT` only.
- `public.resource_files` (`id`, `revision_id`, `slot`, `original_name`, `byte_size`, `storage_provider`, `storage_container`, `object_key`, `storage_state`, `upload_completed_at`, `detected_format`, `sha256`, `antivirus_result`, `check_status`, `extracted_pages`, `duplicate_of_file_id`, `created_at`) — `SELECT` only (`extracted_text` intentionally omitted to keep metadata reads lightweight).
- `public.file_hash_claims` (`sha256`, `file_id`, `claimed_at`), `public.resource_revisions` (`id`, `resource_id`), and `public.resources` (`id`, `title`, `status`) — `SELECT` only.

## Error Handling
- Invalid SHA-256 format in `GetHashClaim` returns `*db.AppError` (`422 validation_error`) prior to executing SQL.
- `GetCheckJob`, `GetCheckJobByRevision`, and `GetFileByID` map `pgx.ErrNoRows` via `db.MapPGError(err)` to `404 not_found`.
- `GetHashClaim` treats `pgx.ErrNoRows` as `(nil, nil)` (not an error) while propagating real SQL/connection errors through `db.MapPGError`.
- Never writes `public.file_check_jobs` from the HTTP service tier (`UpdateCheckJobState` is strictly prohibited here and owned by `services/worker-file-check/internal/repository/check_repo.go`).

## Config / Env Vars
- None directly; receives `*db.Pool` configured via `DATABASE_URL` and `DB_STATEMENT_TIMEOUT` in `services/resource/cmd/server/main.go`.

## Test Notes
- Integration tests (`file_test.go` against disposable PostgreSQL 17.12 with migrations `20261125000100`–`20261125001200`):
  - `GetCheckJob` / `GetCheckJobByRevision` return `CheckJob` after `app_private.submit_resource` creates the job and return `404 not_found` for unknown UUIDs.
  - `ListFilesByRevision` returns attached files ordered `slot ASC` (`1..5`) and `[]FileMetadata{}` for link-only revisions.
  - `GetHashClaim` returns `nil, nil` when unclaimed, returns `&HashClaim` after `antivirus_result='clean'` on a `processing`/`pending_review`/`published` resource triggers `app_private.sync_hash_claim`, returns `nil, nil` once the owning resource transitions to `rejected` (`resources_hash_claims` trigger clears the claim), and rejects malformed non-hex hashes with `422`.
