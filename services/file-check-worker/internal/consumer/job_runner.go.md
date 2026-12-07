# `services/file-check-worker/internal/consumer/job_runner.go`

## Purpose
Orchestrates the end-to-end asynchronous verification pipeline for submitted resource revisions (`CHK1-7`, `UPL2`, `UPL6`, `MOD6`, `REL3`). Pulls `resource.check_requested` events from NATS JetStream and sweeps due/expired-lease rows in `public.file_check_jobs` for crash recovery, claims jobs idempotently with lease heartbeats, verifies file magic bytes and archive structure (`CHK1`), computes SHA-256 digests (`CHK3`), streams quarantine objects through ClamAV (`CHK2`), arbitrates intra-revision and cross-resource exact hash duplicates (`CHK3`) plus same-course title similarity `>= 0.6` (`CHK4`), extracts up to 50 pages of PDF/DOCX/PPTX text without OCR (`CHK5`), promotes verified clean files from quarantine to clean storage (`CHK7`), retries transient infrastructure failures up to 3 times before transitioning to `check_failed` (`CHK6`), and validates link-only revisions cleanly.

## Imports
- `context`
- `crypto/sha256`
- `encoding/hex`
- `errors`
- `fmt`
- `io`
- `log/slog`
- `net/url`
- `os`
- `strings`
- `sync`
- `time`
- `github.com/google/uuid`
- `golang.org/x/sync/errgroup`
- `github.com/nustverse/nustverse/services/pkg/events`
- `github.com/nustverse/nustverse/services/pkg/storage`
- `github.com/nustverse/nustverse/services/file-check-worker/internal/extractor`
- `github.com/nustverse/nustverse/services/file-check-worker/internal/repository`
- `github.com/nustverse/nustverse/services/file-check-worker/internal/scanner`

## Exports
```go
package consumer

type RunnerConfig struct {
	Concurrency     int
	JobLease        time.Duration
	SweepInterval   time.Duration
	AckWait         time.Duration
	MaxDeliver      int
	MaxFileBytes    int64
	MaxExtractPages int
	SimilarityMin   float32 // default 0.60, runtime policy accepts 0..1
}

type JobRunner struct {
	repo      repository.CheckRepository
	storage   storage.Client
	clamav    scanner.Scanner
	inspector scanner.Inspector
	extractor extractor.Extractor
	nats      *events.Client
	cfg       RunnerConfig
	logger    *slog.Logger
}

func NewJobRunner(
	repo repository.CheckRepository,
	store storage.Client,
	clamav scanner.Scanner,
	inspector scanner.Inspector,
	extractor extractor.Extractor,
	natsClient *events.Client,
	cfg RunnerConfig,
	logger *slog.Logger,
) *JobRunner

func (r *JobRunner) Run(ctx context.Context) error
func (r *JobRunner) ProcessJobByID(ctx context.Context, jobID uuid.UUID) error
func (r *JobRunner) ProcessRevisionByID(ctx context.Context, revisionID uuid.UUID) error
```

Internal types & helpers:
```go
type processedFileOutcome struct {
	File            repository.JobFileRecord
	DetectedFormat  string
	SHA256          string
	AntivirusResult string
	ExtractedText   string
	ExtractedPages  int16
}

func (r *JobRunner) runConsumer(ctx context.Context) error
func (r *JobRunner) runSweeper(ctx context.Context) error
func (r *JobRunner) handleEvent(ctx context.Context, env events.EventEnvelope) error
func (r *JobRunner) executeClaimedJob(ctx context.Context, job repository.ClaimedJob) error
func (r *JobRunner) startLeaseHeartbeat(ctx context.Context, jobID uuid.UUID) func()
func (r *JobRunner) processLinkRevision(ctx context.Context, job repository.ClaimedJob) error
func (r *JobRunner) processFilesRevision(ctx context.Context, job repository.ClaimedJob) error
func (r *JobRunner) checkSingleFile(ctx context.Context, file repository.JobFileRecord) (processedFileOutcome, *repository.HashConflict, error)
func (r *JobRunner) rejectRevision(ctx context.Context, job repository.ClaimedJob, reason string, details map[string]any, updates []repository.RejectedFileUpdate) error
func (r *JobRunner) handleTransientFailure(ctx context.Context, job repository.ClaimedJob, cause error) error
func (r *JobRunner) deleteQuarantineBestEffort(ctx context.Context, files []repository.JobFileRecord)
func (r *JobRunner) deleteCleanAndQuarantineBestEffort(ctx context.Context, files []repository.JobFileRecord, promoted []repository.JobFileRecord)
func retryBackoff(attempt int16) time.Duration
```

## Connections to Other Files
- Constructed and launched by `services/file-check-worker/cmd/worker/main.go` (receiving `RunnerConfig`, `CheckRepo`, `storage.Client`, `ClamAVClient`, `SignatureInspector`, `TextExtractor`, and `events.Client`).
- Consumes NATS JetStream messages via `events.Client.EnsurePullConsumer` and `events.Client.ConsumeLoop` (`services/pkg/events/nats.go`) using durable pull consumer `"file-check-worker"` filtered on `"nustverse.resource.check_requested"` (`stream: "NUSTVERSE_EVENTS"`).
- Calls `storage.Client` (`OpenObject`, `PromoteToClean`, `DeleteObject`) from `services/pkg/storage/storage.go`.
- Calls `scanner.Inspector.Inspect` (`services/file-check-worker/internal/scanner/signature.go`) and `scanner.Scanner.ScanReader` (`services/file-check-worker/internal/scanner/clamav.go`).
- Calls `extractor.Extractor.Extract` (`services/file-check-worker/internal/extractor/text.go`).
- Calls `repository.CheckRepository` (`services/file-check-worker/internal/repository/check_repo.go`) for atomic claiming, lease heartbeats, stale exhausted-lease recovery, hash-conflict arbitration, duplicate flagging, and state transitions.

## Endpoints / Logic Owned
*(Background worker consumer ; exposes no HTTP routes directly.)*

- **Dual Intake & Crash Recovery (`Run`)**:
  - Starts `runConsumer` and `runSweeper` concurrently inside an `errgroup`:
       - If MarkRevisionPassed fails transiently after PromoteToClean, preserve clean objects. On retry, read the same file object_key from quarantine first, falling back to the clean container only on storage.ErrObjectNotFound. Revalidate byte size, hash, signature and antivirus results before committing. Do not treat access/network errors as missing objects. On a HashDuplicateError remove only this revision's copies, never the winning file's object. Promotion remains idempotent and no signed read is issued until publication.
    - `handleEvent`: decodes `events.ResourceCheckRequestedPayload` from `env.Payload`; if `env.EntityID != uuid.Nil` calls `ProcessJobByID(ctx, env.EntityID)`, else if `payload.RevisionID != uuid.Nil` calls `ProcessRevisionByID(ctx, payload.RevisionID)`, else returns `events.ErrPoisonMessage`.
    - `runSweeper`: ticks every `cfg.SweepInterval` (default `30s`):
      1. Calls `repo.FailExpiredExhaustedJobs(ctx, cfg.Concurrency*4)` so any job stuck at `state = 'running' AND attempts >= 4 AND lease_until <= now()` after a worker crash transitions cleanly to `check_failed` (`CHK6`, `REL3`).
      2. Calls `repo.ListDueJobIDs(ctx, cfg.Concurrency*4)` and dispatches due jobs up to available concurrency.
  - Both NATS and sweeper converge on `ClaimJob` / `ClaimJobByRevision` (`attempts = attempts + 1`, `state = 'running'`, `lease_until = now() + cfg.JobLease`). Already-succeeded, failed, superseded, or actively leased jobs return `claimed = false, nil` (idempotent across redeliveries and multi-replica pods).
  - `startLeaseHeartbeat` renews `ExtendLease` every `cfg.JobLease / 3` while `executeClaimedJob` runs so multi-file 25 MiB scans do not lose their lease.
- **Link Revision Path (`processLinkRevision`)**:
  - Parses `job.LinkURL` (`url.ParseRequestURI`) verifying `http` or `https` scheme, non-empty hostname, and no whitespace (matching `public.resource_revisions` check constraint).
  - On invalid URL: calls `repo.RejectRevision` (`reason: "Invalid resource link URL"`, `audit_log` recorded).
  - On valid URL: calls `repo.MarkRevisionPassed` (`Files: nil`, `SimilarityMin: cfg.SimilarityMin`) which inserts same-course `resource_duplicate_flags` (`>= 0.60`), sets `resource_revisions.check_status = 'passed'`, queues the content check while `resources.status = 'processing'`, and marks `file_check_jobs.state = 'succeeded'`.
- **File Revision Pipeline (`processFilesRevision` & `checkSingleFile`, `CHK1-7`)**:
  - Verifies `1 <= len(job.Files) <= 5` and every file has `UploadCompletedAt != nil` (if empty/incomplete, rejects deterministically).
  - Phase 1 ; Verify every file in `BucketQuarantine` before promoting any file to `BucketClean`:
    1. Streams `storage.BucketQuarantine` object via `r.storage.OpenObject` into a bounded temp file (`os.CreateTemp("", "nv-chk-*")`, strictly removed in `defer os.Remove`) via `io.LimitReader(rc, cfg.MaxFileBytes+1)` + `sha256.New()` (`io.MultiWriter`). Rejects `actualBytes == 0 || actualBytes > cfg.MaxFileBytes` (`CHK1`, `UPL2`).
    2. Runs `r.inspector.Inspect(tmpFile, file.OriginalName)` (`CHK1`): verifies magic bytes & archive safety, returning `InspectionResult{Format, MIMEType, ...}` and rewinding `tmpFile` to `0`. On `ErrUnsupportedFormat`, `ErrSpoofedType`, or `ErrCorruptFile`, deletes ALL quarantine objects for the revision and calls `RejectRevision` with `DetectedFormat: nil` (preserving `resource_files.detected_format` CHECK constraint).
    3. Runs `r.clamav.ScanReader(ctx, tmpFile, actualSize)` (`CHK2`):
       - On `errors.Is(err, scanner.ErrInfected)`: immediately deletes ALL quarantine objects for the revision (`CHK2`), sets `antivirus_result = 'infected'` on the offending file (`'pending'` on unexamined siblings, `DetectedFormat` set only for verified files), sets `storage_state = 'deleted'`, transitions resource to `rejected` (`reason: "Malware detected in uploaded file"`, `details: {"signature": scanRes.Signature, "file_id": file.FileID}`), and exits `nil` (zero retries).
    4. Checks exact SHA-256 duplicates (`CHK3`):
       - First checks intra-revision map `seenHashes[sum]` (if two slots in the same revision share a hash, sets `duplicate_of_file_id = seenHashes[sum]`).
       - Otherwise calls `r.repo.LookupHashClaim(ctx, sum, file.FileID)`. If contested, deletes ALL quarantine objects, sets `duplicate_of_file_id = &conflict.ExistingFileID`, and calls `RejectRevision` (`reason: "Duplicate of an existing uploaded file"`, `details: {"existing_file_id": ..., "existing_resource_id": ..., "sha256": sum}`).
    5. Runs `r.extractor.Extract(tmpFile, string(inspectRes.Format), cfg.MaxExtractPages)` (`CHK5`): extracts up to 50 pages of plain UTF-8 text for `pdf`/`docx`/`pptx` (no OCR; `xlsx`/`jpg`/`png`/`zip` return `"", 0, nil`). Non-fatal parser errors on clean files log `slog.Warn` and degrade gracefully to `"", 0`.
  - Phase 2 ; Promote & Atomically Commit (`CHK3`, `CHK4`, `CHK7`):
    1. Promotes each verified file via `r.storage.PromoteToClean(ctx, file.ObjectKey)` (`BucketQuarantine` -> `BucketClean`), tracking `promoted` for rollback.
    2. Calls `r.repo.MarkRevisionPassed(...)`:
       - If `*repository.HashDuplicateError` is returned (concurrent upload won `file_hash_claims_pkey` race between `LookupHashClaim` and commit), calls `deleteCleanAndQuarantineBestEffort(ctx, job.Files, promoted)` so no orphaned blobs stay in `BucketClean` or `BucketQuarantine`, then calls `RejectRevision` with `duplicate_of_file_id = &dupErr.Conflict.ExistingFileID`.
       - If MarkRevisionPassed fails transiently after PromoteToClean, preserve clean objects. On retry, read the same file object_key from quarantine first, falling back to the clean container only on storage.ErrObjectNotFound. Revalidate byte size, hash, signature and antivirus results before committing. Do not treat access/network errors as missing objects. On a HashDuplicateError remove only this revision's copies, never the winning file's object. Promotion remains idempotent and no signed read is issued until publication.
- **Retry & `check_failed` Terminal Handling (`CHK6`, `REL3`)**:
  - `ClaimJob` increments `job.Attempts` (`1..4`):
    - On transient errors (`storage` outage, `scanner.ErrScannerUnavailable`, DB `503`/connection drop) when `job.Attempts <= 3`: calls `repo.RequeueJob(ctx, job.JobID, retryBackoff(job.Attempts), safeErrMsg)` (`15s`, `45s`, `120s`) and returns `nil` to `ConsumeLoop` (or returns error to NATS `NakWithDelay` if `RequeueJob` itself fails).
    - When `job.Attempts >= 4` (initial attempt + 3 retries exhausted): calls `repo.MarkCheckFailed(ctx, job.JobID, job.ResourceID, job.RevisionID, safeErrMsg)` setting `file_check_jobs.state = 'failed'`, `resource_revisions.check_status = 'failed'`, `resource_files.check_status = 'failed'`, and `resources.status = 'check_failed'` (preserving metadata/files per `REL3` and emitting `resource.status_changed` to `event_outbox`), then acks the NATS message (`nil`).

## DB Tables & Columns Touched
- Delegates all SQL operations to `repository.CheckRepository` (`public.file_check_jobs`, `public.resources`, `public.resource_revisions`, `public.resource_files`, `public.file_hash_claims`, `public.resource_duplicate_flags`, `public.course_offerings`, `public.audit_log`, `public.event_outbox`).

## Error Handling
- JSON decode errors or nil IDs in `handleEvent` return `events.ErrPoisonMessage` so `ConsumeLoop` terms malformed messages immediately.
- Deterministic rejection conditions (`ErrInfected`, `ErrUnsupportedFormat`, `ErrSpoofedType`, `ErrCorruptFile`, intra/cross-resource exact `file_hash_claims` conflict, invalid link URL) NEVER consume retry budget: they transition the resource to `rejected`, clean up quarantine/clean blobs, write `audit_log`, and ack the NATS message.
- Transient infra failures retry up to 3 times (`attempts` 1 -> 2 -> 3 -> 4), then deterministically transition to `check_failed` (`CHK6`).
- Always removes temp files (`os.Remove`) in `defer` and stops the lease heartbeat goroutine on exit.

## Config / Env Vars
- Receives `RunnerConfig` built in `services/file-check-worker/cmd/worker/main.go` from `WORKER_CONCURRENCY`, `FILE_CHECK_JOB_LEASE`, `FILE_CHECK_SWEEP_INTERVAL`, `FILE_CHECK_ACK_WAIT`, `FILE_CHECK_MAX_DELIVER`, `uploads.max_bytes` (`25`), `checks.extract_pages` (`50`), and `checks.title_similarity` (`0.60`).

## Test Notes
- Unit tests (`job_runner_test.go`) with mock `CheckRepository`, mock `storage.Client`, mock `scanner.Scanner`, mock `scanner.Inspector`, and mock `extractor.Extractor`:
  - Happy path (2 clean PDFs): verifies magic-byte inspection, SHA-256 computation, ClamAV scan, 50-page text extraction, `PromoteToClean`, and `MarkRevisionPassed` (queues content scoring).
  - Infected file (`CHK2`): verifies deletion of all quarantine objects, zero `PromoteToClean` calls, `antivirus_result = 'infected'`, `RejectRevision` (`rejected`), and zero retries.
  - Spoofed file (`CHK1`, e.g. `.pdf` with ELF header): verifies `DetectedFormat == nil` in `RejectedFileUpdate`, immediate `rejected` transition, and quarantine deletion.
  - Intra-revision duplicate & concurrent `*HashDuplicateError` (`CHK3`): verifies `duplicate_of_file_id` linkage, cleanup of any promoted clean + quarantine blobs, and `rejected` transition.
  - Transient ClamAV outage (`CHK6`): verifies `RequeueJob` on attempts 1..3 (`15s`, `45s`, `120s`) and `MarkCheckFailed` (`status = 'check_failed'`) on attempt 4 while preserving resource metadata.
  - Link-only revision: validates `http(s)` URL, skips storage/ClamAV, computes title similarity, and queues content scoring (or transitions to `rejected` on `ftp://`).

## Merged worker details
Bound each claimed execution by min(parent deadline, 110s), leaving AckWait/lease
margin. Stream at most 25 MiB to a temporary file while hashing via crypto/sha256;
remove scratch files on every outcome. Signature checks, ClamAV, exact hash claims
and first-50-page extraction remain separate stages. The database attempt budget
is one initial try plus three retries, independent of JetStream MaxDeliver=5.
Tests must cover a transient DB failure after promotion and successful retry from
the private clean copy, without deleting a different revision's winning hash object.

## Subject prefix contract
Resolve the filter with events.Client.SubjectForTopic("resource.check_requested") before
EnsurePullConsumer. The shown nustverse prefix is the default only. A non-default
NATS_SUBJECT_PREFIX must work for publishing and consuming together; add that unit
case. Durable names stay tied to the canonical worker directories.

## Implementation corrections
NewJobRunner applies local concurrency 1 defaults; Validate rejects out-of-range limits before startup.
A shared semaphore bounds NATS and recovery work together. FetchBatch is 1 per intake loop to avoid
prefetched message lease expiry. Each attempt has a 110s context; a failed heartbeat cancels processing.
Repository.WithAttempt fences all final/retry writes. Runner.Metrics records attempts, failures and retries.
The pipeline verifies declared byte size and storage provider/container as well as the streamed cap.
RejectRevision deletes this revision's copies in both buckets, including clean copies from earlier attempts.
A deletion outage retries rather than falsely recording successful deletion. Persisted errors are fixed safe
messages. SHA/AV rejection writes follow the corrected repository trigger order. Extractor failures are
nonfatal. Antivirus signatures are included in malware audit details. No object belonging to a winning
hash claim is removed. Public methods and temporary-file cleanup remain as specified.

Persist CheckedFileUpdate.StorageContainer from storage.ContainerName(BucketClean) after promotion,
so provider metadata and storage_state agree and permanent removal cannot leave a clean object accessible.

Rejection must also delete each original signed PUT ingress key (`resource_id/file_id`) from quarantine,
in addition to the immutable checked key (`resource_id/revision_id/file_id`) in both buckets. Delete all
ingress sources before the checked copies, so a source-delete outage retries with checked bytes intact.
Do not record successful rejection/deletion until storage cleanup succeeds. Never delete the winning
duplicate's bytes or another resource's key. Late in-flight PUTs and abandoned sessions still require a
separate quarantine lifecycle policy; this cleanup covers copies present during deterministic rejection.

## Runtime settings

Load FilePolicy before claiming each job. Apply file count, slots, verified formats, byte limits, extraction pages, attempt budget and optional title flags per attempt. Signature checks, malware rejection and exact-hash rejection are mandatory.
