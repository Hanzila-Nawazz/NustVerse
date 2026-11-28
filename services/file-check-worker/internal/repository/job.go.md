# `services/file-check-worker/internal/repository/job.go`

## Purpose
PostgreSQL data-access layer for asynchronous file-check job claiming, lease extension, SHA-256 duplicate arbitration, same-course title-similarity flagging, and atomic revision state transitions (`CHK1-7`, `MOD6`, `REL3`, `20261125000300`, `20261125000400`, `20261125000600`). Coordinates directly with `app_private.resource_state_guard`, `app_private.file_hash_changed` (`sync_hash_claim`), `app_private.resource_hashes_changed`, and `app_private.enqueue_workflow_event` triggers while respecting every PostgreSQL `CHECK` constraint.

**Architectural & Contradiction Reconciliation**:
- **Canonical directory & interface (`services/worker-file-check/internal/repository/check_repo.go`)**: Per `blueprint/CHECKLIST.md`, `services/worker-file-check/cmd/worker/main.go.md`, `services/worker-file-check/internal/consumer/job_runner.go.md`, and `services/worker-file-check/internal/repository/check_repo.go.md`, the canonical path for this repository is `services/worker-file-check/internal/repository/check_repo.go` (`CheckRepository` / `CheckRepo`), whereas `services/file-check-worker/internal/repository/job.go` is the earlier thin-draft path. Both paths must implement the exact schema, types, and transaction contracts below until worker directories are consolidated.
- **Fixes 6 contradictions from the earlier thin stub**:
  1. **Exact SQL table names (`public.file_check_jobs` and `public.file_hash_claims`)**: Replaces non-existent `check_jobs` and `duplicate_claims` from the stub with **`public.file_check_jobs`** and **`public.file_hash_claims`** (`20261125000300_create_resource_uploads.sql`).
  2. **Removes `UpsertSearchDocument` (`20261125000700_create_search.sql`)**: The earlier stub claimed `UpsertSearchDocument` writes to `resource_search_documents` right after checks pass. In PostgreSQL (`20261125000700`), `app_private.refresh_resource_search(uuid)` indexes rows **only when `resources.status = 'published'`** and deletes non-published rows! Instead, the worker persists `extracted_text` and `extracted_pages` into **`public.resource_files`**, and PostgreSQL triggers (`resources_search`, `resource_files_search` -> `app_private.refresh_affected_search()`) automatically build `public.resource_search_documents` later when a moderator/admin publishes the resource.
  3. **Exact SQL state & enum values**: Uses lowercase snake_case DB constraints:
     - `public.file_check_jobs.state`: `'queued' | 'running' | 'succeeded' | 'failed'` (NOT `"Processing"`).
     - `public.file_check_jobs.attempts`: `smallint BETWEEN 0 AND 4` (`1` initial + `3` retries per `CHK6`).
     - `public.resources.status`: `'processing' | 'pending_review' | 'rejected' | 'check_failed'` (NOT `"Pending Review"`, `"Check failed"`).
     - `public.resource_revisions.check_status`: `'pending' | 'running' | 'passed' | 'failed'`.
     - `public.resource_files.storage_state`: `'quarantine' | 'clean' | 'deleted'`; `antivirus_result`: `'pending' | 'clean' | 'infected' | 'error'`; `check_status`: `'pending' | 'running' | 'passed' | 'failed'`; `detected_format`: `'pdf' | 'docx' | 'pptx' | 'xlsx' | 'jpg' | 'png' | 'zip'`.
  4. **Adds lease-safe claiming & sweeper discovery (`ListDueJobIDs`, `ClaimJob`, `ClaimJobByRevision`, `ExtendLease`)**: Prevents duplicate execution between concurrent NATS pull deliveries and the DB stale-lease recovery sweeper (`FILE_CHECK_SWEEP_INTERVAL=30s`).
  5. **Concurrency-safe hash duplicate arbitration (`file_hash_claims_pkey`, `20261125000300`)**: Relies on PostgreSQL's `file_hash_claims(sha256 PRIMARY KEY)` populated automatically by the `resource_files_hash` trigger (`app_private.sync_hash_claim`) and catches `23505` (`db.IsUniqueViolation`) as `&HashDuplicateError{Conflict: ...}` rather than relying on race-prone pre-checks alone (`PROJECT_CONTEXT.md`).
  6. **Adds same-course title similarity (`CHK4`), `audit_log` writes (`ADM4`), and `REL3` metadata preservation**: `MarkRevisionPassed` populates `public.resource_duplicate_flags` (`extensions.similarity(cand.title, $2) >= 0.6`), `RejectRevision` writes `public.audit_log` (`actor_id = NULL`, `action = 'rejected'`), and `MarkCheckFailed` transitions to `'check_failed'` without deleting resource metadata or revision records (`REL3`).

## Imports
- `context`
- `encoding/json`
- `errors`
- `fmt`
- `time`
- `github.com/google/uuid`
- `github.com/jackc/pgx/v5`
- `github.com/nustverse/nustverse/services/pkg/db`

## Exports
```go
package repository

type JobFileRecord struct {
	FileID            uuid.UUID
	RevisionID        uuid.UUID
	Slot              int16
	OriginalName      string
	ByteSize          int64
	StorageProvider   string
	StorageContainer  string
	ObjectKey         string
	StorageState      string
	UploadCompletedAt *time.Time
}

type ClaimedJob struct {
	JobID       uuid.UUID
	ResourceID  uuid.UUID
	RevisionID  uuid.UUID
	UploaderID  uuid.UUID
	OfferingID  uuid.UUID
	CourseID    uuid.UUID
	Title       string
	ContentKind string // "files" | "link"
	LinkURL     *string
	Attempts    int16
	Files       []JobFileRecord
}

type HashConflict struct {
	SHA256             string
	ExistingFileID     uuid.UUID
	ExistingResourceID uuid.UUID
}

type HashDuplicateError struct {
	Conflict HashConflict
}

func (e *HashDuplicateError) Error() string

type CheckedFileUpdate struct {
	FileID          uuid.UUID
	DetectedFormat  string // "pdf" | "docx" | "pptx" | "xlsx" | "jpg" | "png" | "zip"
	SHA256          string
	AntivirusResult string // "clean"
	ExtractedText   string
	ExtractedPages  int16  // 0..50 (0 unless format in pdf/docx/pptx)
}

type RejectedFileUpdate struct {
	FileID            uuid.UUID
	DetectedFormat    *string
	SHA256            *string
	AntivirusResult   string // "pending" | "clean" | "infected" | "error"
	DuplicateOfFileID *uuid.UUID
}

type MarkPassedParams struct {
	JobID         uuid.UUID
	ResourceID    uuid.UUID
	RevisionID    uuid.UUID
	CourseID      uuid.UUID
	Title         string
	SimilarityMin float32 // 0.60 per CHK4 / resource_duplicate_flags CHECK
	Files         []CheckedFileUpdate
}

type RejectRevisionParams struct {
	JobID      uuid.UUID
	ResourceID uuid.UUID
	RevisionID uuid.UUID
	Reason     string
	Details    map[string]any
	Files      []RejectedFileUpdate
}

type CheckRepository interface {
	ListDueJobIDs(ctx context.Context, limit int) ([]uuid.UUID, error)
	ClaimJob(ctx context.Context, jobID uuid.UUID, lease time.Duration) (ClaimedJob, bool, error)
	ClaimJobByRevision(ctx context.Context, revisionID uuid.UUID, lease time.Duration) (ClaimedJob, bool, error)
	ExtendLease(ctx context.Context, jobID uuid.UUID, lease time.Duration) error
	LookupHashClaim(ctx context.Context, sha256 string, excludeFileID uuid.UUID) (*HashConflict, error)
	MarkRevisionPassed(ctx context.Context, params MarkPassedParams) error
	RejectRevision(ctx context.Context, params RejectRevisionParams) error
	RequeueJob(ctx context.Context, jobID uuid.UUID, backoff time.Duration, errMsg string) error
	MarkCheckFailed(ctx context.Context, jobID, resourceID, revisionID uuid.UUID, errMsg string) error
}

// JobRepository aliases CheckRepository for callers still referencing the earlier draft interface name.
type JobRepository = CheckRepository

type CheckRepo struct {
	pool *db.Pool
}

func NewCheckRepo(pool *db.Pool) *CheckRepo
```

Internal helpers:
```go
func (r *CheckRepo) claimWhere(ctx context.Context, whereClause string, arg uuid.UUID, lease time.Duration) (ClaimedJob, bool, error)
func insertSimilarTitleFlags(ctx context.Context, tx pgx.Tx, resourceID, courseID uuid.UUID, title string, minSim float32) error
```

## Connections to Other Files
- Uses `db.Pool` (`WithTx`, `WithReadTx`, `IsUniqueViolation`) from `services/pkg/db/postgres.go`.
- Constructed in `services/file-check-worker/cmd/main.go` (canonical: `services/worker-file-check/cmd/worker/main.go`).
- Consumed by `services/worker-file-check/internal/consumer/job_runner.go` (and legacy `services/file-check-worker/internal/worker/consumer.go`).
- Coordinates with `services/worker-file-check/internal/repository/check_repo.go` (canonical twin).

## Endpoints / Logic Owned
- **Sweeper Discovery (`ListDueJobIDs`)**:
  - Uses partial index `file_check_jobs_queue_idx` inside `WithReadTx`:
    ```sql
    SELECT id
    FROM public.file_check_jobs
    WHERE (state = 'queued' AND available_at <= now())
       OR (state = 'running' AND lease_until <= now())
    ORDER BY available_at ASC, created_at ASC
    LIMIT $1
    ```
- **Atomic Lease Claiming (`ClaimJob`, `ClaimJobByRevision`)**:
  - Inside `WithTx`:
    - Atomically transitions eligible row:
      ```sql
      UPDATE public.file_check_jobs
      SET state = 'running', attempts = attempts + 1, lease_until = now() + $2::interval
      WHERE <id = $1 | revision_id = $1>
        AND attempts < 4
        AND ((state = 'queued' AND available_at <= now()) OR (state = 'running' AND lease_until <= now()))
      RETURNING id, revision_id, attempts
      ```
    - If `pgx.ErrNoRows`: returns `(ClaimedJob{}, false, nil)` so duplicate NATS messages or overlapping sweeper runs exit idempotently.
    - Hydrates `ClaimedJob` joining `public.resource_revisions v`, `public.resources r`, and `public.course_offerings o`. If `r.status <> 'processing'` or `r.current_revision_id <> v.id` (e.g., superseded by a newer revision), marks job `succeeded` (`completed_at = now(), lease_until = NULL`) and returns `(ClaimedJob{}, false, nil)`.
    - Loads `public.resource_files` ordered by `slot ASC` and sets `v.check_status = 'running'` and `f.check_status = 'running'`.
- **Lease Heartbeat (`ExtendLease`)**:
  - Executes `UPDATE public.file_check_jobs SET lease_until = now() + $2::interval WHERE id = $1 AND state = 'running'`.
- **Early Hash Duplicate Lookup (`LookupHashClaim`, `CHK3`)**:
  - Queries `SELECT c.sha256, c.file_id, v.resource_id FROM public.file_hash_claims c JOIN public.resource_files f ON f.id = c.file_id JOIN public.resource_revisions v ON v.id = f.revision_id WHERE c.sha256 = $1 AND c.file_id <> $2`. Returns `nil, nil` when absent.
- **Atomic Check Pass & Title Similarity (`MarkRevisionPassed`, `CHK3`, `CHK4`, `CHK7`)**:
  - Executes inside `WithTx` in strict constraint order (matching `resources_state_guard` and `resource_files` CHECKs):
    1. Updates each `public.resource_files` row (`detected_format`, `sha256`, `antivirus_result = 'clean'`, `storage_state = 'clean'`, `check_status = 'passed'`, `extracted_text`, `extracted_pages`). Firing `resource_files_hash` invokes `app_private.sync_hash_claim`, which claims `sha256` in `public.file_hash_claims`. If PostgreSQL raises `23505` on `file_hash_claims_pkey` (concurrent duplicate upload race), rolls back, looks up the winning claim via `LookupHashClaim` (or detects intra-revision duplicate), and returns `&HashDuplicateError{Conflict: ...}`.
    2. Updates `public.resource_revisions SET check_status = 'passed' WHERE id = $1`.
    3. Inserts same-course title similarity flags (`CHK4`):
       ```sql
       INSERT INTO public.resource_duplicate_flags (resource_id, candidate_resource_id, similarity)
       SELECT $1, cand.id, extensions.similarity(cand.title, $2)::real
       FROM public.resources cand
       JOIN public.course_offerings o ON o.id = cand.offering_id
       WHERE o.course_id = $3
         AND cand.id <> $1
         AND cand.status IN ('pending_review', 'published', 'hidden')
         AND extensions.similarity(cand.title, $2) >= $4
       ON CONFLICT (resource_id, candidate_resource_id) DO UPDATE SET similarity = excluded.similarity
       ```
    4. Updates `public.resources SET status = 'pending_review' WHERE id = $1` (triggers `app_private.resource_state_guard` setting `pending_since = now()` and `resources_outbox` inserting `'resource.status_changed'` into `public.event_outbox`).
    5. Marks `public.file_check_jobs SET state = 'succeeded', lease_until = NULL, last_error = NULL, completed_at = now() WHERE id = $1`.
- **Deterministic Rejection (`RejectRevision`, `CHK1`, `CHK2`, `CHK3`)**:
  - Inside `WithTx`: updates `resource_files` (`detected_format`, `sha256`, `antivirus_result`, `duplicate_of_file_id`, `storage_state = 'deleted'`, `check_status = 'failed'`), `resource_revisions.check_status = 'failed'`, `resources.status = 'rejected'` (fires `resources_outbox` + clears `file_hash_claims`), inserts `public.audit_log` (`actor_id = NULL`, `entity_type = 'resource'`, `action = 'rejected'`, `reason`, `details`), and marks `file_check_jobs.state = 'succeeded'`.
- **Retry & Terminal Failure (`RequeueJob`, `MarkCheckFailed`, `CHK6`, `REL3`)**:
  - `RequeueJob`: sets `file_check_jobs` (`state = 'queued'`, `available_at = now() + $2::interval`, `lease_until = NULL`, `last_error = left($3, 500)`) where `state = 'running'`.
  - `MarkCheckFailed`: inside `WithTx`, sets `file_check_jobs` (`state = 'failed'`, `lease_until = NULL`, `last_error = left($4, 500)`, `completed_at = now()`), `resource_revisions.check_status = 'failed'`, `resource_files.check_status = 'failed'`, `resources.status = 'check_failed'` (preserving metadata per `REL3` and firing `resources_outbox`), and inserts `public.audit_log` (`actor_id = NULL`, `entity_type = 'resource'`, `entity_id = resourceID`, `action = 'check_failed'`, `reason = left($4, 500)`).

## DB Tables & Columns Touched
- `public.file_check_jobs` (`id`, `revision_id`, `state`, `attempts`, `available_at`, `lease_until`, `last_error`, `completed_at`, `created_at`)
- `public.resources` (`id`, `uploader_id`, `offering_id`, `title`, `status`, `current_revision_id`, `pending_since`, `updated_at`)
- `public.resource_revisions` (`id`, `resource_id`, `content_kind`, `link_url`, `check_status`)
- `public.resource_files` (`id`, `revision_id`, `slot`, `original_name`, `byte_size`, `storage_provider`, `storage_container`, `object_key`, `storage_state`, `upload_completed_at`, `detected_format`, `sha256`, `antivirus_result`, `check_status`, `extracted_text`, `extracted_pages`, `duplicate_of_file_id`)
- `public.file_hash_claims` (`sha256`, `file_id`, `claimed_at`) — written automatically via `app_private.sync_hash_claim`
- `public.resource_duplicate_flags` (`resource_id`, `candidate_resource_id`, `similarity`, `created_at`)
- `public.course_offerings` (`id`, `course_id`)
- `public.audit_log` (`id`, `actor_id`, `entity_type`, `entity_id`, `action`, `reason`, `details`, `created_at`)
- `public.event_outbox` (inserted automatically by `resources_outbox` trigger on `resources.status` change).

## Error Handling
- `23505` on `file_hash_claims_pkey` inside `MarkRevisionPassed` rolls back the transaction cleanly and returns `&HashDuplicateError{Conflict: ...}` so `JobRunner` rejects the duplicate upload without retrying.
- Transient PostgreSQL serialization/deadlock (`40001`, `40P01`) and connection errors propagate to `JobRunner` so retry budget (`attempts <= 3`) or NATS redelivery handles recovery safely.
- Violating any SQL `CHECK` constraint (`extracted_pages > 0` on non-text formats, `similarity < 0.6`, `antivirus_result <> 'clean'` on `check_status = 'passed'`) fails the transaction cleanly rather than leaving partial state.

## Config / Env Vars
- None directly; consumes `*db.Pool` configured in `services/file-check-worker/cmd/main.go` (`services/worker-file-check/cmd/worker/main.go`).

## Test Notes
- Integration tests against disposable PostgreSQL 17.12 (`supabase/migrations/20261125000100`–`20261125001200`):
  - Concurrent `ClaimJob` calls on the same job grant the lease to exactly one caller (`attempts == 1`, `claimed == true`) and return `claimed == false` to the runner-up.
  - `MarkRevisionPassed` satisfies `resources_state_guard`, flags same-course titles with `similarity >= 0.60`, inserts `file_hash_claims`, emits `'resource.status_changed'` to `public.event_outbox`, and sets `resources.status = 'pending_review'`.
  - Concurrent `MarkRevisionPassed` with identical `sha256` succeeds for the first resource and returns `*HashDuplicateError` for the second (`CHK3`).
  - `RejectRevision` updates `storage_state = 'deleted'`, sets `resources.status = 'rejected'`, and writes `public.audit_log` with `actor_id IS NULL`.
  - `MarkCheckFailed` sets `resources.status = 'check_failed'` and `file_check_jobs.state = 'failed'` while preserving all `resources`/`resource_revisions` metadata (`CHK6`, `REL3`).
