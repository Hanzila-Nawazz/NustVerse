# Blueprint: `services/file-check-worker/internal/worker/consumer.go`

## Purpose

The **NATS JetStream consumer** for the file-check worker. Subscribes to the
`resource.check_requested` subject (published into the `NUSTVERSE` stream by the
`app_private.enqueue_workflow_event` trigger in migration
`20261125000600_create_notifications.sql` whenever a row is inserted into
`file_check_jobs`), pulls jobs one at a time, and dispatches each to the
**checker pipeline** (`services/file-check-worker/internal/worker/checker.go`).

Responsibilities:
- Claim a `file_check_jobs` row with an advisory lease (`lease_until = now() + 2 min`)
  before processing, to prevent two worker replicas from running the same job
  concurrently (CHK7: idempotent worker handling).
- Invoke the pipeline: ClamAV scan → format/signature detection → SHA-256 hash →
  title-similarity check → text extraction (up to 50 pages for PDF/DOCX/PPTX).
- Write results back to `resource_files` and `resource_revisions`, transition
  `file_check_jobs.state`, and update `resources.status`
  (`processing → pending_review` on pass, `processing → check_failed` on permanent failure).
- NAK with exponential backoff on transient errors; call `msg.Term()` after the
  maximum retry count (`attempts >= 3`, CHK6) so the resource moves to `check_failed`.
- Acknowledge the NATS message only after a successful DB commit.

---

## Package

```go
package worker
```

---

## Imports

```go
import (
    "context"
    "encoding/json"
    "errors"
    "fmt"
    "log/slog"
    "time"

    "github.com/nats-io/nats.go/jetstream"

    "github.com/nustverse/services/pkg/db"      // services/pkg/db/pool.go
    "github.com/nustverse/file-check-worker/internal/repository" // internal/repository/job.go
    "github.com/nustverse/file-check-worker/internal/worker"     // checker.go, clamav.go, extractor.go
)
```

---

## Exports

```go
// Consumer is the NATS JetStream pull consumer for the file-check worker.
type Consumer struct {
    js       jetstream.JetStream
    consumer jetstream.Consumer     // durable pull consumer "file-check-worker"
    jobRepo  *repository.JobRepository  // internal/repository/job.go
    checker  *Checker                   // internal/worker/checker.go
    logger   *slog.Logger
}

// NewConsumer creates the durable pull consumer "file-check-worker" on the
// "NUSTVERSE" stream (filtering on "resource.check_requested") and returns a
// Consumer ready to call Run().
func NewConsumer(
    js jetstream.JetStream,
    jobRepo *repository.JobRepository,
    checker *Checker,
    logger *slog.Logger,
) (*Consumer, error)

// Run blocks, pulling check-requested messages until ctx is cancelled.
// Call in a goroutine from cmd/main.go.
func (c *Consumer) Run(ctx context.Context)
```

---

## JetStream configuration

```
Stream:          "NUSTVERSE"
Subject filter:  "resource.check_requested"
Consumer name:   "file-check-worker"   (durable)
Deliver policy:  DeliverAll
Ack policy:      AckExplicit
Max deliver:     4           // 1 initial + 3 retries = CHK6 "retry up to 3 times"
Ack wait:        3 min       // CHK5: checks ≤ 2 min for 25 MB; allow 3 min for safety
```

---

## Event payload

```go
// CheckRequestedEvent mirrors the jsonb written by app_private.enqueue_workflow_event()
// in migration 20261125000600 when a row is inserted into file_check_jobs.
type CheckRequestedEvent struct {
    RevisionID string `json:"revision_id"` // resource_revisions.id (UUID)
}
```

---

## `Run()` logic

```go
func (c *Consumer) Run(ctx context.Context) {
    for {
        msgs, err := c.consumer.Fetch(1, jetstream.FetchMaxWait(5*time.Second))
        if err != nil {
            if ctx.Err() != nil { return }
            if errors.Is(err, nats.ErrTimeout) { continue }
            c.logger.Error("fetch error", "err", err)
            continue
        }
        for msg := range msgs.Messages() {
            c.handle(ctx, msg)
        }
    }
}

func (c *Consumer) handle(ctx context.Context, msg jetstream.Msg) {
    meta, _ := msg.Metadata()
    deliveries := meta.NumDelivered

    var evt CheckRequestedEvent
    if err := json.Unmarshal(msg.Data(), &evt); err != nil {
        c.logger.Error("malformed payload", "err", err)
        _ = msg.Term() // permanent failure; do not redeliver
        return
    }

    // Claim the job row with a lease to prevent concurrent processing.
    job, err := c.jobRepo.ClaimJob(ctx, evt.RevisionID)
    if errors.Is(err, repository.ErrAlreadyClaimed) {
        // Another replica has the lease — ACK to avoid duplicate processing.
        c.logger.Info("job already claimed", "revision_id", evt.RevisionID)
        _ = msg.Ack()
        return
    }
    if err != nil {
        c.logger.Error("claim failed", "err", err)
        _ = msg.NakWithDelay(backoff(deliveries))
        return
    }

    if err := c.checker.Run(ctx, job); err != nil {
        c.logger.Error("check failed", "revision_id", evt.RevisionID,
            "attempts", job.Attempts, "err", err)
        if job.Attempts >= 3 {
            // CHK6: exceeded retry limit → mark check_failed permanently.
            _ = c.jobRepo.MarkFailed(ctx, job.ID, err.Error())
            _ = msg.Term()
        } else {
            _ = c.jobRepo.ReleaseLease(ctx, job.ID, err.Error())
            _ = msg.NakWithDelay(backoff(deliveries))
        }
        return
    }

    _ = msg.Ack()
}

// backoff returns exponential wait durations for NAK redelivery.
func backoff(deliveries uint64) time.Duration {
    base := []time.Duration{10, 30, 60}
    idx := int(deliveries) - 1
    if idx < 0 { idx = 0 }
    if idx >= len(base) { idx = len(base) - 1 }
    return base[idx] * time.Second
}
```

---

## Connections to other files

| File | Relationship |
|---|---|
| `services/file-check-worker/cmd/main.go` | Constructs `NewConsumer(...)` and calls `go consumer.Run(ctx)` |
| `services/file-check-worker/internal/worker/checker.go` | `Checker.Run(ctx, job)` — orchestrates the full pipeline |
| `services/file-check-worker/internal/worker/clamav.go` | ClamAV scanner (called by `checker.go`) |
| `services/file-check-worker/internal/worker/extractor.go` | Text extractor for PDF/DOCX/PPTX (called by `checker.go`) |
| `services/file-check-worker/internal/repository/job.go` | `JobRepository` — `ClaimJob`, `MarkFailed`, `ReleaseLease` |
| `services/pkg/nats/client.go` | Provides the `jetstream.JetStream` context |
| `services/pkg/db/pool.go` | Provides the `*pgxpool.Pool` for `JobRepository` |
| `services/file-check-worker/internal/config/config.go` | Config is read in `cmd/main.go` and passed down |
| `services/file-check-worker/go.mod` | Module: `github.com/nustverse/file-check-worker` |

---

## DB tables / columns touched

| Table | Columns | Operation |
|---|---|---|
| `file_check_jobs` | `id`, `revision_id`, `state`, `attempts`, `lease_until`, `last_error`, `completed_at`, `available_at` | SELECT FOR UPDATE (claim); UPDATE state/lease; UPDATE on completion |
| `resource_files` | `id`, `revision_id`, `sha256`, `antivirus_result`, `detected_format`, `check_status`, `extracted_text`, `extracted_pages`, `storage_state`, `duplicate_of_file_id` | UPDATE after each check step |
| `resource_revisions` | `id`, `resource_id`, `check_status` | UPDATE to `passed` or `failed` |
| `resources` | `id`, `status`, `current_revision_id` | UPDATE `processing → pending_review` or `processing → check_failed` |
| `file_hash_claims` | `sha256`, `file_id` | INSERT (idempotent); triggers `app_private.sync_hash_claim` via trigger |
| `resource_duplicate_flags` | `resource_id`, `candidate_resource_id`, `similarity` | INSERT on title similarity ≥ 0.6 |

(All via service-role pool; RLS bypassed at the connection level as approved.)

---

## Error handling

| Scenario | Behaviour |
|---|---|
| Malformed NATS payload | `msg.Term()` — discarded, never redelivered |
| `file_check_jobs` row already leased by another replica | `msg.Ack()` — deduplication, no reprocessing |
| ClamAV reports infected file | `resource_files.antivirus_result = 'infected'`, file quarantine record soft-deleted (CHK3), job marked `failed`, `msg.Term()` |
| SHA-256 exact duplicate of a published/pending file | `resource_files.duplicate_of_file_id` set; resource linked to existing; `msg.Ack()` (CHK4) |
| Title similarity ≥ 0.6 for same-course resources | `resource_duplicate_flags` row inserted; check still passes; `msg.Ack()` (CHK4) |
| Transient error (DB, ClamAV socket) | `msg.NakWithDelay(backoff(n))` up to `attempts = 2` |
| `attempts >= 3` on failure | `job.state = failed`, `resources.status = check_failed` (CHK6), `msg.Term()` |
| Graceful shutdown (`ctx` cancelled) | `Run()` exits; in-flight job's lease expires after `AckWait`, JetStream redelivers |

---

## Config / env vars

Consumed indirectly via `services/pkg/config/config.go`:

| Variable | Used for |
|---|---|
| `NATS_URL` | JetStream connection |
| `DATABASE_URL` | PostgreSQL service-role DSN |
| `CLAMAV_ADDR` | ClamAV clamd socket address (default `clamav:3310`) |
| `STORAGE_PROVIDER` | `minio` or `azureblob` — for downloading quarantined files |
| `MINIO_ENDPOINT` / `MINIO_ACCESS_KEY` / `MINIO_SECRET_KEY` | When `STORAGE_PROVIDER=minio` |
| `AZURE_STORAGE_ACCOUNT` / `AZURE_STORAGE_KEY` | When `STORAGE_PROVIDER=azureblob` |
| `QUARANTINE_BUCKET` | Bucket where uploaded files await scanning |
| `LOG_LEVEL` | Structured log verbosity |

---

## Test notes

- **Unit — happy path**: mock `Checker.Run` returning nil; deliver a valid event; assert
  `ClaimJob` called, `msg.Ack()` called.
- **Unit — already claimed**: mock `ClaimJob` returning `ErrAlreadyClaimed`; assert
  `msg.Ack()` called, `Checker.Run` NOT called.
- **Unit — transient failure (attempts < 3)**: mock `Checker.Run` returning an error on a
  job with `Attempts = 1`; assert `ReleaseLease` called and `NakWithDelay` called.
- **Unit — permanent failure (attempts = 3)**: mock `Checker.Run` returning an error on a
  job with `Attempts = 3`; assert `MarkFailed` called and `msg.Term()` called.
- **Unit — infected file**: mock ClamAV returning FOUND; assert resource file marked
  `antivirus_result = 'infected'`, job `state = failed`, `msg.Term()`.
- **Unit — malformed JSON**: deliver garbage bytes; assert `msg.Term()` called.
- **Integration**: run against NATS + PostgreSQL + mock ClamAV; submit a resource to
  `processing`; assert `file_check_jobs` row transitions `queued → running → succeeded`,
  `resource_revisions.check_status = passed`, `resources.status = pending_review`.
- **Concurrency**: launch two consumer instances; deliver one message; assert only one
  processes it (lease-based deduplication).
- **Timing (CHK5)**: assert that a 25 MB PDF completes within 2 min under normal load.
- Coverage target ≥ 60% (MNT2).
