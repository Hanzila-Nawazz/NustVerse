# `services/file-check-worker/internal/repository/check_repo.go`

## Purpose
Encapsulates all PostgreSQL persistence, lease-based job claiming, stale-lease exhaustion recovery, hash-duplicate arbitration, same-course title-similarity flagging, and atomic state transitions for `file-check-worker` (`CHK1-7`, `MOD6`, `REL3`, `20261125000300`, `20261125000400`, `20261125000600`, `20261125000700`). Coordinates with `app_private.resource_state_guard`, `app_private.sync_hash_claim`, and `app_private.enqueue_workflow_event` triggers while respecting every `public.resources`, `public.resource_revisions`, `public.resource_files`, `public.file_check_jobs`, `public.file_hash_claims`, and `public.resource_duplicate_flags` constraint.

## Imports
- `context`
- `encoding/json`
- `errors`
- `fmt`
- `time`
- `github.com/google/uuid`
- `github.com/jackc/pgx/v5`
- `github.com/nustverse/nustverse/services/pkg/db`

## Exported Structs, Interfaces & Functions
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
	Attempts    int16 // 1..4 (1 initial + up to 3 retries)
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
	StorageContainer string // actual clean container after promotion
	FileID          uuid.UUID
	DetectedFormat  string // "pdf" | "docx" | "pptx" | "xlsx" | "jpg" | "png" | "zip"
	SHA256          string // lowercase 64-char hex
	AntivirusResult string // "clean"
	ExtractedText   string
	ExtractedPages  int16  // 0..50; must be 0 unless DetectedFormat in {"pdf","docx","pptx"}
}

type RejectedFileUpdate struct {
	FileID            uuid.UUID
	DetectedFormat    *string    // nil if signature inspection failed; otherwise one of the 7 valid formats
	SHA256            *string    // nil or lowercase 64-char hex
	AntivirusResult   string     // "pending" | "clean" | "infected" | "error"
	DuplicateOfFileID *uuid.UUID // optional; must never equal FileID
}

type MarkPassedParams struct {
	JobID         uuid.UUID
	ResourceID    uuid.UUID
	RevisionID    uuid.UUID
	CourseID      uuid.UUID
	Title         string
	SimilarityMin float32 // [0.60, 1.00] per CHK4 / resource_duplicate_flags CHECK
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
	FailExpiredExhaustedJobs(ctx context.Context, limit int) (int, error)
}

type CheckRepo struct {
	pool *db.Pool
}

func NewCheckRepo(pool *db.Pool) *CheckRepo
```

Internal helpers:
```go
func (r *CheckRepo) claimWhere(ctx context.Context, matchSQL string, arg uuid.UUID, lease time.Duration) (ClaimedJob, bool, error)
func insertSimilarTitleFlags(ctx context.Context, tx pgx.Tx, resourceID, courseID uuid.UUID, title string, minSim float32) error
```

## Connections to Other Files
- Uses `db.Pool` (`WithTx`, `WithReadTx`, `IsUniqueViolation`, `MapPGError`) from `services/pkg/db/postgres.go`.
- Constructed in `services/file-check-worker/cmd/worker/main.go`.
- Consumed by `services/file-check-worker/internal/consumer/job_runner.go`.

## Endpoints / Logic Owned
*(Repository layer ; exposes no HTTP routes directly.)*

- **Sweeper Discovery (`ListDueJobIDs`)**:
  - Executes inside `WithReadTx` using partial index `file_check_jobs_queue_idx` (`WHERE state IN ('queued','running')`):
    ```sql
    SELECT id FROM public.file_check_jobs
    WHERE attempts < 4
      AND ((state = 'queued' AND available_at <= now())
        OR (state = 'running' AND lease_until <= now()))
    ORDER BY available_at ASC, created_at ASC
    LIMIT $1
    ```
- **Stale Attempt-4 Lease Recovery (`FailExpiredExhaustedJobs`, `CHK6`, `REL3`)**:
  - Recovers from worker crashes during the 4th and final attempt (`attempts = 4`, where `CHECK (attempts BETWEEN 0 AND 4)` prohibits incrementing `attempts` further):
  - Queries up to `limit` rows where `state = 'running' AND attempts >= 4 AND lease_until <= now()` with `FOR UPDATE SKIP LOCKED`, and transitions each via the same state updates as `MarkCheckFailed` (`file_check_jobs.state = 'failed'`, `resource_revisions.check_status = 'failed'`, `resource_files.check_status = 'failed'`, `resources.status = 'check_failed'`, `audit_log` with `actor_id = NULL`, `action = 'check_failed'`), preventing permanent `'processing'` limbo.
- **Atomic Lease Claiming (`ClaimJob`, `ClaimJobByRevision`)**:
  - Executes inside `WithTx`:
    - Atomically claims the job row:
      ```sql
      UPDATE public.file_check_jobs
      SET state = 'running', attempts = attempts + 1, lease_until = now() + $2::interval
      WHERE <match> AND attempts < 4
        AND ((state = 'queued' AND available_at <= now())
          OR (state = 'running' AND lease_until <= now()))
      RETURNING id, revision_id, attempts
      ```
    - If `pgx.ErrNoRows`, returns `(ClaimedJob{}, false, nil)` so duplicate NATS deliveries or concurrent sweeper polls exit idempotently.
    - Hydrates `ClaimedJob` by joining `public.resource_revisions v`, `public.resources r`, and `public.course_offerings o` (`FOR UPDATE OF r`):
      - Verifies `r.status = 'processing'` and `r.current_revision_id = v.id`; if superseded by a newer submission or already transitioned out of `'processing'`, marks `file_check_jobs` (`state = 'succeeded'`, `lease_until = NULL`, `completed_at = now()`) and returns `(ClaimedJob{}, false, nil)`.
    - Loads ordered `public.resource_files` (`ORDER BY slot ASC`) for `v.id`.
    - Sets `public.resource_revisions.check_status = 'running'` and `public.resource_files.check_status = 'running'` for `v.id`.
- **Lease Heartbeat (`ExtendLease`)**:
  - Executes `UPDATE public.file_check_jobs SET lease_until = now() + $2::interval WHERE id = $1 AND state = 'running'`.
- **Hash Duplicate Lookup (`LookupHashClaim`, `CHK3`)**:
  - Queries inside `WithReadTx`:
    ```sql
    SELECT c.sha256, c.file_id, v.resource_id
    FROM public.file_hash_claims c
    JOIN public.resource_files f ON f.id = c.file_id
    JOIN public.resource_revisions v ON v.id = f.revision_id
    WHERE c.sha256 = $1 AND c.file_id <> $2
    ```
  - Returns `(nil, nil)` when `pgx.ErrNoRows`.
- **Atomic Pass & Title Similarity (`MarkRevisionPassed`, `CHK3`, `CHK4`, `CHK7`)**:
  - Runs inside `WithTx` in strict constraint-satisfying order (works for both `"files"` and `"link"` revisions; for `"link"`, `params.Files` is empty):
    1. For each file in `params.Files`: updates `public.resource_files` (`detected_format`, `sha256`, `antivirus_result = 'clean'`, `storage_state = 'clean'`, `check_status = 'passed'`, `extracted_text`, `extracted_pages`).
       - The `resource_files_hash` trigger executes `app_private.sync_hash_claim`, inserting `(sha256, file_id)` into `public.file_hash_claims`.
       - If PostgreSQL raises `23505` on `file_hash_claims_pkey` (concurrent duplicate upload race), rolls back the transaction, looks up the winning claim via `LookupHashClaim` (outside the rolled-back tx), and returns `&HashDuplicateError{Conflict: ...}` so `JobRunner` cleans up promoted clean blobs and rejects deterministically.
    2. Updates `public.resource_revisions SET check_status = 'passed' WHERE id = $1`.
    3. Inserts same-course title similarity flags (`CHK4`, `SimilarityMin >= 0.60`):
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
    4. Calls `app_private.queue_content_check(revision_id)` to record a content job and its outbox event. The resource stays in `processing` until the content worker records a result and moves it to `pending_review`.
    5. Marks `public.file_check_jobs SET state = 'succeeded', lease_until = NULL, last_error = NULL, completed_at = now() WHERE id = $1`.
- **Deterministic Rejection (`RejectRevision`, `CHK1`, `CHK2`, `CHK3`)**:
  - Lock and validate the running job's attempt, unexpired lease and current processing revision.
  - In one transaction, set the revision check status to failed and resource status to rejected FIRST.
    This releases hash claims through resources_hash_claims before duplicate SHA/clean AV metadata
    can fire resource_files_hash. Updating duplicate file hashes while still processing would raise 23505.
  - Mark every sibling file failed/deleted, then record verified formats, SHA, antivirus and duplicate IDs.
    Unverified formats remain NULL. Insert system audit reason/details and complete the job atomically.
- **Retry Scheduling & Terminal Failure (`RequeueJob`, `MarkCheckFailed`, `CHK6`, `REL3`)**:
  - `RequeueJob`: updates `public.file_check_jobs SET state = 'queued', available_at = now() + $2::interval, lease_until = NULL, last_error = left($3, 500) WHERE id = $1 AND state = 'running'`.
  - `MarkCheckFailed`: inside `WithTx`, updates:
    - `public.file_check_jobs` (`state = 'failed'`, `lease_until = NULL`, `last_error = left($4, 500)`, `completed_at = now()`),
    - `public.resource_revisions` (`check_status = 'failed'`),
    - `public.resource_files` (`check_status = 'failed'` for rows in `revisionID`),
    - `public.resources` (`status = 'check_failed'`, preserving all metadata/files per `REL3` and firing `resources_outbox`),
    - `public.audit_log` (`actor_id = NULL`, `entity_type = 'resource'`, `entity_id = resourceID`, `action = 'check_failed'`, `reason = left($4, 500)`).

## DB Tables & Columns Touched
- `public.file_check_jobs`: `id`, `revision_id`, `state`, `attempts`, `available_at`, `lease_until`, `last_error`, `completed_at`, `created_at`
- `public.resources`: `id`, `uploader_id`, `offering_id`, `title`, `status`, `current_revision_id`, `pending_since`, `updated_at`
- `public.resource_revisions`: `id`, `resource_id`, `content_kind`, `link_url`, `check_status`
- `public.resource_files`: `id`, `revision_id`, `slot`, `original_name`, `byte_size`, `storage_provider`, `storage_container`, `object_key`, `storage_state`, `upload_completed_at`, `detected_format`, `sha256`, `antivirus_result`, `check_status`, `extracted_text`, `extracted_pages`, `duplicate_of_file_id`
- `public.file_hash_claims`: `sha256`, `file_id`, `claimed_at` (read directly; written via `app_private.sync_hash_claim`)
- `public.resource_duplicate_flags`: `resource_id`, `candidate_resource_id`, `similarity`, `created_at`
- `public.course_offerings`: `id`, `course_id` (read only)
- `public.audit_log`: `actor_id`, `entity_type`, `entity_id`, `action`, `reason`, `details` (insert only)
- PostgreSQL triggers fired automatically: `app_private.resource_state_guard`, `app_private.file_hash_changed` (`sync_hash_claim`), `app_private.resource_hashes_changed`, `app_private.enqueue_workflow_event` (writes `public.event_outbox`).

## Error Handling
- Catches `db.IsUniqueViolation(err, "file_hash_claims_pkey")` inside `MarkRevisionPassed` and returns `&HashDuplicateError{Conflict: ...}` so `JobRunner` rejects the duplicate cleanly without retrying.
- Callers (`JobRunner`) must pass `DetectedFormat = nil` in `RejectedFileUpdate` when signature inspection failed so `public.resource_files.detected_format` `CHECK` constraint (`pdf|docx|pptx|xlsx|jpg|png|zip`) is never violated, and `SHA256` must be lowercase 64-char hex or `nil`.
- Transient DB errors (`40001`, `40P01`, connection drops) map through `db.MapPGError` / propagate wrapped so `JobRunner` and NATS retry cleanly.

## Config / Env Vars
- None directly; receives `*db.Pool` configured by `services/file-check-worker/cmd/worker/main.go`.

## Test Notes
- Integration tests (`check_repo_test.go`) against disposable PostgreSQL 17.12 (`supabase/migrations/20261125000100`–`20261125001200`):
  - Concurrent `ClaimJob` calls on the same `jobID` allow exactly one worker to claim (`attempts == 1`, `claimed == true`) and return `claimed == false` to the second caller.
  - `MarkRevisionPassed` passes `resources_state_guard` (requires `upload_completed_at IS NOT NULL`), creates `resource_duplicate_flags` for same-course titles `>= 0.60`, inserts `file_hash_claims`, writes the content-check outbox event and leaves the resource in `processing` until content scoring completes.
  - Concurrent `MarkRevisionPassed` with identical SHA-256 across two different resources succeeds for the first and returns `*HashDuplicateError` for the second (`CHK3`).
  - `RejectRevision` with infected/spoofed/duplicate files records `audit_log` (`actor_id IS NULL`), sets `storage_state = 'deleted'`, leaves `detected_format = NULL` when unverified, and transitions resource to `rejected`.
  - `MarkCheckFailed` and `FailExpiredExhaustedJobs` transition to `check_failed` while preserving `resources` and `resource_revisions` metadata (`CHK6`, `REL3`).

## Implemented lease fencing and tests
WithAttempt(ctx, attempts) carries the claimed attempt into heartbeat, completion, requeue and failure writes.
ErrLeaseLost rejects expired or superseded attempts before mutations; job and resource locks serialize final
transitions. Repository pool fields use an internal transactionStore interface for unit injection, while public
constructors still accept *db.Pool. Tagged local integration replays all migrations with synthetic Auth fixture
columns and uses the restricted scanner role with Auth schema usage revoked. It checks claiming, duplicate
rollback/rejection, title flags, retries, events and recovery.

Infra acceptance correction: passed files persist the adapter-provided clean storage_container in the same
transaction as clean status/hash. Reject blank containers. This makes later removal delete actual clean bytes.

## Runtime settings

Read checks.attempts when claiming, listing and recovering jobs. Recovery handles due queued jobs and expired running jobs now beyond the configured attempt limit. MarkPassedParams includes SkipTitleFlags and accepts similarity from 0 to 1.
