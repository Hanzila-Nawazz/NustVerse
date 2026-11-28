# `services/file-check-worker/cmd/main.go`

## Purpose
Application entrypoint for the NustVerse asynchronous file-check background worker (`CHK1-7`, `UPL2`, `UPL6`, `REL1`, `REL3`, `MNT1`, `SEC8`). Initializes configuration, structured JSON logging, PostgreSQL connection pooling, provider-agnostic object storage (`MinIO` or `Azure Blob`), ClamAV `clamd` TCP scanner, magic-byte signature inspector, PDF/DOCX/PPTX text extractor, NATS JetStream consumer + transactional `OutboxRelay`, check repository, `JobRunner`, and the `/healthz` + `/readyz` HTTP probe server, coordinating concurrent execution and lease-safe graceful shutdown on `SIGINT`/`SIGTERM`.

**Architectural & Contradiction Reconciliation**:
- **Canonical directory (`services/worker-file-check/cmd/worker/main.go`)**: As established in `blueprint/CHECKLIST.md`, `infra/docker/service.Dockerfile`, `infra/k8s/keda-and-hpa.yml`, and `services/worker-file-check/cmd/worker/main.go.md`, the canonical blueprint path for this entrypoint is `services/worker-file-check/cmd/worker/main.go`. `services/file-check-worker/cmd/main.go` is the earlier thin-draft path (referenced by `services/go.work` and `infra/docker-compose.yml`). Both paths must implement the exact contract below until directory naming is consolidated.
- **Fixes 6 contradictions from the earlier thin stub**:
  1. **Pull consumer on `NUSTVERSE_EVENTS` / `nustverse.resource.check_requested` (NOT push consumer on `UPLOAD_EVENTS` / `upload.submitted`)**: Subscribes via durable **pull** consumer `"worker-file-check"` on unified stream **`NUSTVERSE_EVENTS`** filtered to subject **`nustverse.resource.check_requested`** (`events.TopicResourceCheckRequested` via `services/pkg/events/nats.go`), matching `infra/nats/jetstream.conf` and KEDA `worker-file-check-scaler` in `infra/k8s/keda-and-hpa.yml`.
  2. **Adds transactional `OutboxRelay` & DB lease sweeper (`REL3`, `20261125000600`)**: Launches `events.OutboxRelay` alongside `JobRunner` so `resource.status_changed` rows written to `public.event_outbox` by `resources_outbox` trigger (`processing` -> `pending_review` / `rejected` / `check_failed`) relay immediately to NATS JetStream, and runs `JobRunner`'s periodic sweeper (`FILE_CHECK_SWEEP_INTERVAL=30s`) to recover missed or expired-lease jobs.
  3. **Adds `/healthz` + `/readyz` HTTP probe server (`HEALTH_ADDR=:8080`)**: Runs `telemetry.ServeHealth` with `postgres`, `nats`, and `clamav` dependency checks and `SetDraining(true)` on shutdown, matching `infra/docker/service.Dockerfile` and `infra/k8s/keda-and-hpa.yml`.
  4. **Provider-agnostic `storage.Client` (`MinIO` or `Azure Blob`, `AGENTS.md`)**: Replaces direct MinIO client initialization with `storage.NewClient(startupCtx, cfg.Base.Storage)` so AKS deployments switch to Azure Blob seamlessly.
  5. **Canonical retry budget & SQL state names (`CHK6`, `20261125000300`)**: Earlier stub wrote `AckWait: 2m`, `MaxDeliver: 3`, `Concurrency: 2`, `msg.Term()`, and `"Check failed"`. In PostgreSQL (`20261125000300`), `public.file_check_jobs.state` is `('queued','running','succeeded','failed')`, `attempts` is `BETWEEN 0 AND 4` (`1` initial + `3` retries per `CHK6`), and `public.resources.status` is `'check_failed'` (preserving metadata per `REL3`). JetStream uses `FILE_CHECK_ACK_WAIT=3m`, `FILE_CHECK_MAX_DELIVER=5`, and `WORKER_CONCURRENCY=4` while `JobRunner` owns attempt counting (`attempts` 1..3 requeue; attempt 4 marks `check_failed`).
  6. **Structured `log/slog` JSON logging (`SEC8`) & `errgroup` lifecycle**: Logs redacted configuration via `cfg.Redacted()` (never printing DB DSNs or storage keys).

## Imports
- `context`
- `errors`
- `fmt`
- `log/slog`
- `os`
- `os/signal`
- `syscall`
- `time`
- `golang.org/x/sync/errgroup`
- `github.com/nustverse/nustverse/services/file-check-worker/internal/config` *(canonical: `services/pkg/config` in `worker-file-check/cmd/worker/main.go`)*
- `github.com/nustverse/nustverse/services/pkg/db`
- `github.com/nustverse/nustverse/services/pkg/events`
- `github.com/nustverse/nustverse/services/pkg/middleware`
- `github.com/nustverse/nustverse/services/pkg/storage`
- `github.com/nustverse/nustverse/services/pkg/telemetry`
- `github.com/nustverse/nustverse/services/worker-file-check/internal/consumer` *(or `file-check-worker/internal/worker` if module tree is kept)*
- `github.com/nustverse/nustverse/services/worker-file-check/internal/extractor`
- `github.com/nustverse/nustverse/services/worker-file-check/internal/repository`
- `github.com/nustverse/nustverse/services/worker-file-check/internal/scanner`

## Exports
```go
package main

// version is injected at build time via -ldflags "-X main.version=..."
var version = "dev"

func main()
```

Internal helpers:
```go
func run(ctx context.Context) error
```
*(In `main()`: calls `run(context.Background())`; logs fatal startup/runtime error via `slog.Error` without secrets and calls `os.Exit(1)`.)*

## Connections to Other Files
- Loads and validates worker, DB, NATS, Storage, and ClamAV settings via `services/file-check-worker/internal/config/config.go` (`config.Load()`; canonical equivalent: `config.Load("worker-file-check")` in `services/pkg/config/config.go` + `loadWorkerRuntimeConfig()` in `services/worker-file-check/cmd/worker/main.go`).
- Initializes JSON logger via `middleware.NewLogger("worker-file-check", cfg.Base.AppEnv, cfg.Base.LogLevel)` (`services/pkg/middleware/logging.go`).
- Opens PostgreSQL pool via `db.NewPool(startupCtx, cfg.Base.Database)` (`services/pkg/db/postgres.go`).
- Initializes provider-agnostic object storage via `storage.NewClient(startupCtx, cfg.Base.Storage)` (`services/pkg/storage/storage.go`).
- Connects NATS JetStream, provisions stream `NUSTVERSE_EVENTS`, and constructs `OutboxRelay` via `events.NewClient` + `EnsureStream` + `events.NewOutboxRelay` (`services/pkg/events/nats.go`, `services/pkg/events/outbox.go`).
- Wires scanners, extractor, repository, and runner (canonical implementations under `services/worker-file-check/internal/`, mapped from `services/file-check-worker/internal/`):
  - `scanner.NewClamAVClient(cfg.Base.ClamAV, logger)` (`services/worker-file-check/internal/scanner/clamav.go` / `services/file-check-worker/internal/worker/clamav.go`)
  - `scanner.NewSignatureInspector()` (`services/worker-file-check/internal/scanner/signature.go`)
  - `extractor.NewTextExtractor()` (`services/worker-file-check/internal/extractor/text.go`)
  - `repository.NewCheckRepo(pool)` (`services/worker-file-check/internal/repository/check_repo.go`)
  - `consumer.NewJobRunner(repo, store, clamavClient, inspector, textExtractor, natsClient, runnerCfg, logger)` (`services/worker-file-check/internal/consumer/job_runner.go`).
- Registers `postgres`, `nats`, and `clamav` readiness checks on `telemetry.NewChecker` and runs `/healthz` + `/readyz` via `telemetry.ServeHealth` (`services/pkg/telemetry/health.go`).
- Built by `services/file-check-worker/Dockerfile` and `infra/docker/service.Dockerfile` (`SERVICE=worker-file-check`, `HEALTH_PORT=8080`); scaled in AKS by `infra/k8s/keda-and-hpa.yml` (`worker-file-check-scaler`, `minReplicaCount: 1`, `maxReplicaCount: 6`).

## Endpoints / Logic Owned
- **Startup Sequence (`run`)**:
  1. Calls `config.Load()` (never requires `SUPABASE_JWT_SECRET` or `SMTP_*`); logs aggregated validation error without secrets and exits `1` on failure.
  2. Sets default structured JSON `slog.Logger` (`NewLogger`) and logs `cfg.Redacted()` at `debug` level.
  3. Opens a bounded `15 * time.Second` `startupCtx`:
     - Opens `db.NewPool(startupCtx, cfg.Base.Database)`.
     - Initializes `storage.NewClient(startupCtx, cfg.Base.Storage)`.
     - Constructs `clamavClient := scanner.NewClamAVClient(cfg.Base.ClamAV, logger)` and calls `clamavClient.Ping(startupCtx)` (logs warning if `APP_ENV=local`; returns startup error in `staging`/`production` so pods with broken AV sidecars do not drain retry budget).
     - Opens `events.NewClient(startupCtx, cfg.Base.NATS, logger)` and calls `natsClient.EnsureStream(startupCtx)` (`NUSTVERSE_EVENTS`, `LimitsPolicy`, `nustverse.>`).
  4. Registers `healthChecker := telemetry.NewChecker("worker-file-check", version, logger, telemetry.PingerCheck("postgres", 2*time.Second, pool), telemetry.PingerCheck("nats", 2*time.Second, natsClient), telemetry.PingerCheck("clamav", 2*time.Second, clamavClient))`.
  5. Instantiates `CheckRepo`, `SignatureInspector`, `TextExtractor`, `JobRunner`, and `OutboxRelay`.
- **Concurrent Runtime Lifecycle (`errgroup`)**:
  - Traps `SIGINT` and `SIGTERM` via `signal.NotifyContext(ctx, syscall.SIGINT, syscall.SIGTERM)`.
  - Launches three coordinated goroutines:
    1. `telemetry.ServeHealth(healthCtx, cfg.Worker.HealthAddr, healthChecker, logger)` serving `GET /healthz` and `GET /readyz` on `:8080`.
    2. `jobRunner.Run(runnerCtx)` running `cfg.Worker.Concurrency` (`4`) pull workers on durable consumer `"worker-file-check"` (`nustverse.resource.check_requested`) plus the `FILE_CHECK_SWEEP_INTERVAL` (`30s`) stale-lease recovery sweeper (`CHK1-7`).
    3. `outboxRelay.Run(relayCtx)` relaying `public.event_outbox` (`resource.status_changed`) generated when checks transition resources to `pending_review`, `rejected`, or `check_failed`.
- **Graceful Shutdown Sequence**:
  1. Signal triggers `sigCtx.Done()` -> immediately calls `healthChecker.SetDraining(true)` so `/readyz` returns `503 {"status":"draining"}`.
  2. Cancels `runnerCtx` so `JobRunner` stops claiming new NATS messages/DB jobs while finishing in-flight file scans within `cfg.Worker.ShutdownTimeout` (`30s`).
  3. After `jobRunner.Run` returns, cancels `relayCtx` and `healthCtx` so final `event_outbox` transitions flush cleanly.
  4. Closes `natsClient.Close()` and `pool.Close()` in reverse initialization order (`storage.Client` holds stateless HTTP clients).

## DB Tables & Columns Touched
- None directly; injects `*db.Pool` into `CheckRepo` and `OutboxRelay`:
  - `public.file_check_jobs` (`id`, `revision_id`, `state`, `attempts`, `available_at`, `lease_until`, `last_error`, `completed_at`, `created_at`)
  - `public.resources` (`id`, `status`, `current_revision_id`, `pending_since`, `updated_at`)
  - `public.resource_revisions` (`id`, `resource_id`, `content_kind`, `link_url`, `check_status`)
  - `public.resource_files` (`id`, `revision_id`, `slot`, `original_name`, `byte_size`, `storage_provider`, `storage_container`, `object_key`, `storage_state`, `detected_format`, `sha256`, `antivirus_result`, `check_status`, `extracted_text`, `extracted_pages`, `duplicate_of_file_id`)
  - `public.file_hash_claims` (`sha256`, `file_id`, `claimed_at`)
  - `public.resource_duplicate_flags` (`resource_id`, `candidate_resource_id`, `similarity`, `created_at`)
  - `public.audit_log` (`id`, `actor_id`, `entity_type`, `entity_id`, `action`, `reason`, `details`, `created_at`)
  - `public.event_outbox` (`id`, `topic`, `entity_id`, `payload`, `created_at`, `delivered_at`)
  - `public.course_offerings` (`id`, `course_id`).

## Error Handling
- Invalid config, unreachable PostgreSQL, invalid storage config, or NATS stream setup failure logs a single structured error (redacting `DATABASE_URL`, `STORAGE_SECRET_KEY`, and `NATS_URL` passwords per `SEC8`) and exits `1`.
- ClamAV startup `Ping` failure logs a warning in `APP_ENV=local` and exits `1` in `staging`/`production`.
- Individual job panics/transient errors never crash the worker process: `JobRunner` enforces the 3-retry limit (`attempts` 1..3 requeue; attempt 4 -> `check_failed`, `CHK6`) while `OutboxRelay` retries NATS publishes with bounded backoff.
- Normal `SIGINT`/`SIGTERM` cancellation drains cleanly and exits `0`; fatal `errgroup` errors cancel sibling goroutines and exit `1`.

## Config / Env Vars
Consumes `config.Config` via `services/file-check-worker/internal/config/config.go` (or `services/pkg/config/config.go` + `loadWorkerRuntimeConfig()`):
- **Core**: `APP_ENV`, `LOG_LEVEL`, `SHUTDOWN_TIMEOUT` (`30s`), `HEALTH_ADDR` (`:8080`)
- **Database**: `DATABASE_URL`, `DB_MAX_CONNS`, `DB_MIN_CONNS`, `DB_STATEMENT_TIMEOUT`, `DB_REQUIRE_TLS`
- **Storage**: `STORAGE_PROVIDER` (`minio` | `azure_blob`), `STORAGE_ENDPOINT`, `STORAGE_PUBLIC_ENDPOINT`, `STORAGE_REGION`, `STORAGE_USE_SSL`, `STORAGE_ACCESS_KEY`, `STORAGE_SECRET_KEY`, `STORAGE_QUARANTINE_BUCKET`, `STORAGE_CLEAN_BUCKET`
- **NATS / Outbox**: `NATS_URL`, `NATS_STREAM_NAME` (`NUSTVERSE_EVENTS`), `NATS_SUBJECT_PREFIX` (`nustverse`), `NATS_CONNECT_TIMEOUT`, `OUTBOX_POLL_INTERVAL`, `OUTBOX_BATCH_SIZE`
- **ClamAV**: `CLAMAV_ADDR` (fallback `CLAMAV_ADDRESS`), `CLAMAV_DIAL_TIMEOUT` (`5s`), `CLAMAV_SCAN_TIMEOUT` (`90s`), `CLAMAV_CHUNK_SIZE` (`65536`)
- **Worker Tuning**: `WORKER_CONCURRENCY` (`4`, `1..32`), `FILE_CHECK_JOB_LEASE` (`3m`), `FILE_CHECK_SWEEP_INTERVAL` (`30s`), `FILE_CHECK_ACK_WAIT` (`3m`), `FILE_CHECK_MAX_DELIVER` (`5`), `MAX_FILE_SIZE_MB` (`25`), `MAX_EXTRACT_PAGES` (`50`), `TITLE_SIMILARITY_MIN` (`0.60`)

## Test Notes
- Smoke & lifecycle tests (`main_test.go`):
  - Fails fast (`exit 1`) when `DATABASE_URL`, `NATS_URL`, `STORAGE_QUARANTINE_BUCKET`, or `CLAMAV_ADDR` is missing, and does NOT require `SUPABASE_JWT_SECRET` or `SMTP_*`.
  - Cancelling `ctx` marks `/readyz` `503 draining`, stops `JobRunner` from claiming new jobs, waits for active checks to complete within `SHUTDOWN_TIMEOUT`, flushes `OutboxRelay`, closes NATS/DB pools, and leaks zero goroutines.
- Local runtime verification: run alongside local Supabase PostgreSQL (`127.0.0.1:54322`), MinIO, NATS JetStream, and `clamav` container; verify `GET http://127.0.0.1:8080/healthz` and `/readyz` return `200 OK` and a submitted EICAR/clean file transitions through `file_check_jobs` cleanly.
