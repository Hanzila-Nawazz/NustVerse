# `services/worker-file-check/cmd/worker/main.go`

## Purpose
Canonical application entrypoint for the `worker-file-check` background worker (`CHK1-7`, `UPL2`, `UPL6`, `MOD6`, `REL1`, `REL3`, `SEC8`, `MNT1`). Wires environment configuration, structured JSON logging (`log/slog`), PostgreSQL 17.12 connection pooling (`nustverse_backend` least-privilege role), provider-agnostic object storage (`MinIO` or `Azure Blob`), ClamAV `clamd` TCP scanner, magic-byte/archive signature inspector, pure-Go PDF/DOCX/PPTX text extractor, NATS JetStream client + transactional `OutboxRelay`, check repository, `JobRunner`, and the `/healthz` + `/readyz` HTTP probe server, then coordinates concurrent execution with readiness draining and lease-safe graceful shutdown.

**Architectural & Contradiction Reconciliation**:
- **Canonical entrypoint (`services/worker-file-check/cmd/worker/main.go`)**: Built as `./cmd/worker` by `infra/docker/service.Dockerfile` (`SERVICE=worker-file-check`, `HEALTH_PORT=8080`) and scaled by `infra/k8s/keda-and-hpa.yml` (`worker-file-check-scaler`), superseding the earlier `services/file-check-worker/cmd/main.go` draft (`blueprint/CHECKLIST.md`).
- **Complete `consumer.RunnerConfig` wiring (`job_runner.go.md`, `infra/.env.example.md`)**: Parses and validates `MAX_FILE_SIZE_MB` (`25` -> `MaxFileBytes = 26214400`), `MAX_EXTRACT_PAGES` (`50`), and `TITLE_SIMILARITY_MIN` (`0.60`) alongside `WORKER_CONCURRENCY`, `FILE_CHECK_JOB_LEASE`, `FILE_CHECK_SWEEP_INTERVAL`, `FILE_CHECK_ACK_WAIT`, and `FILE_CHECK_MAX_DELIVER`, aligning with PostgreSQL `CHECK` constraints (`20261125000300`).
- **Graceful probe & outbox drain ordering (`worker-notification/cmd/worker/main.go.md`, `outbox.go.md`)**: Derives `healthCtx` and `relayCtx` from `context.WithoutCancel(ctx)` while cancelling `workerCtx` on `SIGINT`/`SIGTERM`, so `/readyz` immediately flips to `503 draining`, `JobRunner` finishes active file scans cleanly, `OutboxRelay` flushes newly committed `resource.status_changed` events to NATS after `JobRunner` exits, and `/healthz`/`/readyz` shuts down last before closing NATS and DB pools.
- **Least-privilege DB role (`AGENTS.md`, `docs/database/application-schema.md`)**: Connects via `DATABASE_URL` as `nustverse_backend` (never `SUPABASE_SERVICE_ROLE_KEY`).

## Imports
- `context`
- `errors`
- `fmt`
- `log/slog`
- `os`
- `os/signal`
- `strconv`
- `strings`
- `syscall`
- `time`
- `golang.org/x/sync/errgroup`
- `github.com/nustverse/nustverse/services/pkg/config`
- `github.com/nustverse/nustverse/services/pkg/db`
- `github.com/nustverse/nustverse/services/pkg/events`
- `github.com/nustverse/nustverse/services/pkg/middleware`
- `github.com/nustverse/nustverse/services/pkg/storage`
- `github.com/nustverse/nustverse/services/pkg/telemetry`
- `github.com/nustverse/nustverse/services/worker-file-check/internal/consumer`
- `github.com/nustverse/nustverse/services/worker-file-check/internal/extractor`
- `github.com/nustverse/nustverse/services/worker-file-check/internal/repository`
- `github.com/nustverse/nustverse/services/worker-file-check/internal/scanner`

## Exports
```go
package main

// version is injected at build time via -ldflags "-X main.version=..." in infra/docker/service.Dockerfile.
var version = "dev"

func main()
```

Internal helpers:
```go
type workerRuntimeConfig struct {
	HealthAddr      string
	Concurrency     int
	JobLease        time.Duration
	SweepInterval   time.Duration
	AckWait         time.Duration
	MaxDeliver      int
	MaxFileBytes    int64
	MaxExtractPages int
	SimilarityMin   float32
}

func run(ctx context.Context) error
func loadWorkerRuntimeConfig() (workerRuntimeConfig, error)
func (c workerRuntimeConfig) runnerConfig() consumer.RunnerConfig
```

## Connections to Other Files
- Loads and validates `config.Config` via `services/pkg/config/config.go` (`config.Load("worker-file-check")`, enforcing `Database`, `NATS`, `Storage`, and `ClamAV` invariants without requiring `SUPABASE_JWT_SECRET`, `SUPABASE_AUTH_HOOK_SECRET`, `REDIS_ADDR`, or `SMTP_*`).
- Initializes structured JSON logger via `middleware.NewLogger("worker-file-check", cfg.Server.Env, cfg.Server.LogLevel)` (`services/pkg/middleware/logging.go`).
- Connects to PostgreSQL 17.12 via `db.NewPool(startupCtx, cfg.Database)` (`services/pkg/db/postgres.go`).
- Initializes `storage.NewClient(startupCtx, cfg.Storage)` (`services/pkg/storage/storage.go`, dispatching to `minio.go` or `azureblob.go`) for reading quarantine uploads, promoting clean files to `BucketClean`, and deleting infected/duplicate quarantine objects.
- Initializes `events.NewClient(startupCtx, cfg.NATS, logger)`, calls `natsClient.EnsureStream(startupCtx)`, and constructs `events.NewOutboxRelay(pool, natsClient, cfg.NATS, logger)` (`services/pkg/events/nats.go`, `services/pkg/events/outbox.go`) so status changes committed by `worker-file-check` (`processing` -> `pending_review` / `rejected` / `check_failed`) relay immediately to NATS JetStream (`nustverse.resource.status_changed`).
- Instantiates worker pipeline components:
  - `scanner.NewClamAVClient(cfg.ClamAV, logger)` (`services/worker-file-check/internal/scanner/clamav.go`)
  - `scanner.NewSignatureInspector()` (`services/worker-file-check/internal/scanner/signature.go`)
  - `extractor.NewTextExtractor()` (`services/worker-file-check/internal/extractor/text.go`)
  - `repository.NewCheckRepo(pool)` (`services/worker-file-check/internal/repository/check_repo.go`)
  - `consumer.NewJobRunner(checkRepo, store, clamavClient, inspector, textExtractor, natsClient, runtimeCfg.runnerConfig(), logger)` (`services/worker-file-check/internal/consumer/job_runner.go`).
- Registers `"postgres"`, `"nats"`, and `"clamav"` readiness checks in `telemetry.NewChecker("worker-file-check", version, logger, ...)` and runs `telemetry.ServeHealth` (`services/pkg/telemetry/health.go`).
- Built as a static `CGO_ENABLED=0` binary by `infra/docker/service.Dockerfile` (`SERVICE=worker-file-check`, `HEALTH_PORT=8080`) and scaled by KEDA JetStream lag rules (`NUSTVERSE_EVENTS` / `"worker-file-check"` on `nustverse.resource.check_requested`) in `infra/k8s/keda-and-hpa.yml`.

## Endpoints / Logic Owned
*(Background worker entrypoint — exposes only internal `/healthz` and `/readyz` probes on `HEALTH_ADDR`, default `:8080`, via `telemetry.ServeHealth`.)*

- **Probe Endpoints (`telemetry.ServeHealth`)**:
  - `GET /healthz`: returns `200 OK` `{"status":"ok","service":"worker-file-check","version":"...","timestamp":"..."}` (never probes DB/NATS/ClamAV).
  - `GET /readyz`: returns `200 OK` when `"postgres"`, `"nats"`, and `"clamav"` `2s`-bounded checks pass, `503 {"status":"degraded",...}` if any fails, or `503 {"status":"draining",...}` during shutdown.
- **Startup Sequence (`run`)**:
  1. Calls `config.Load("worker-file-check")` and `loadWorkerRuntimeConfig()`; returns a wrapped error to `main()` (`os.Exit(1)`) on invalid values:
     - `WORKER_CONCURRENCY` outside `1..32`
     - `FILE_CHECK_JOB_LEASE <= 0`, `FILE_CHECK_SWEEP_INTERVAL <= 0`, or `FILE_CHECK_ACK_WAIT <= 0`
     - `FILE_CHECK_MAX_DELIVER < 1`
     - `MAX_FILE_SIZE_MB` outside `1..25` (`UPL2` / `resource_files.byte_size <= 26214400`)
     - `MAX_EXTRACT_PAGES` outside `1..50` (`CHK5` / `resource_files.extracted_pages <= 50`)
     - `TITLE_SIMILARITY_MIN` outside `[0.60, 1.00]` (`CHK4` / `resource_duplicate_flags.similarity BETWEEN 0.6 AND 1`).
  2. Initializes `slog.Logger` (`middleware.NewLogger`) and sets `slog.SetDefault(logger)`; logs `cfg.Redacted()` at `debug` level.
  3. Opens bounded `15 * time.Second` `startupCtx` to initialize `db.NewPool`, `storage.NewClient`, `scanner.NewClamAVClient` (verifying `clamavClient.Ping(startupCtx)`), and `events.NewClient` (calling `natsClient.EnsureStream(startupCtx)`).
  4. Registers `telemetry.NewChecker("worker-file-check", version, logger, telemetry.PingerCheck("postgres", 2*time.Second, pool), telemetry.PingerCheck("nats", 2*time.Second, natsClient), telemetry.PingerCheck("clamav", 2*time.Second, clamavClient))`.
  5. Instantiates `CheckRepo`, `SignatureInspector`, `TextExtractor`, `JobRunner`, and `OutboxRelay`.
- **Concurrent Runtime & Graceful Shutdown Lifecycle**:
  - Traps `SIGINT` and `SIGTERM` via `sigCtx, stop := signal.NotifyContext(ctx, syscall.SIGINT, syscall.SIGTERM)`.
  - Creates separate `workerCtx, cancelWorker := context.WithCancel(sigCtx)`, `relayCtx, cancelRelay := context.WithCancel(context.WithoutCancel(ctx))`, and `healthCtx, cancelHealth := context.WithCancel(context.WithoutCancel(ctx))` coordinated via `errgroup`:
    1. `telemetry.ServeHealth(healthCtx, runtimeCfg.HealthAddr, healthChecker, logger)` serving `/healthz` and `/readyz` on `:8080`.
    2. `jobRunner.Run(workerCtx)` running the JetStream pull consumer (`"worker-file-check"` on `nustverse.resource.check_requested`) and the `file_check_jobs` stale-lease/missed-job DB recovery sweeper.
    3. `outboxRelay.Run(relayCtx)` relaying `public.event_outbox` rows (`FOR UPDATE SKIP LOCKED`) written when `JobRunner` transitions resources out of `processing`.
  - On `SIGINT`/`SIGTERM`:
    1. Calls `healthChecker.SetDraining(true)` so `/readyz` immediately reports `503 draining`.
    2. Cancels `workerCtx` so `JobRunner` stops claiming new jobs/messages while finishing in-flight file checks cleanly within `cfg.Server.ShutdownTimeout` (default `30s` for workers; any interrupted job's `lease_until` expires safely for another replica).
    3. Calls `cancelRelay()` only **after** `jobRunner.Run` finishes so final `event_outbox` status transitions flush to NATS.
    4. Calls `cancelHealth()`, closes `natsClient.Close()` and `pool.Close()`, and exits cleanly.

## DB Tables & Columns Touched
- None directly in `cmd/worker/main.go`; passes `*db.Pool` to:
  - `repository.CheckRepo`: reads/writes `public.file_check_jobs` (`id`, `revision_id`, `state`, `attempts`, `available_at`, `lease_until`, `last_error`, `completed_at`, `created_at`), `public.resources` (`id`, `uploader_id`, `offering_id`, `title`, `status`, `current_revision_id`, `pending_since`, `updated_at`), `public.resource_revisions` (`id`, `resource_id`, `content_kind`, `link_url`, `check_status`), `public.resource_files` (`id`, `revision_id`, `slot`, `original_name`, `byte_size`, `storage_provider`, `storage_container`, `object_key`, `storage_state`, `upload_completed_at`, `detected_format`, `sha256`, `antivirus_result`, `check_status`, `extracted_text`, `extracted_pages`, `duplicate_of_file_id`), `public.file_hash_claims` (`sha256`, `file_id`, `claimed_at`), `public.resource_duplicate_flags` (`resource_id`, `candidate_resource_id`, `similarity`, `created_at`), `public.audit_log` (`actor_id`, `entity_type`, `entity_id`, `action`, `reason`, `details`, `created_at`), and reads `public.course_offerings` (`id`, `course_id`).
  - `events.OutboxRelay`: reads/updates `public.event_outbox` (`id`, `topic`, `entity_id`, `payload`, `created_at`, `delivered_at`) populated by `app_private.enqueue_workflow_event()`.

## Error Handling
- Missing/invalid startup config, out-of-bounds runtime tuning vars, PostgreSQL connection failure, storage initialization failure, or NATS stream setup failure logs one structured `slog.Error` (never printing `DATABASE_URL` or `STORAGE_SECRET_KEY` per `SEC8`) and calls `os.Exit(1)`.
- ClamAV startup `Ping` failure logs a structured warning when `APP_ENV=local` (allowing local compose boot while `clamd` finishes loading virus definitions) and returns a startup error in `staging`/`production` so pods with broken AV sidecars do not pull jobs and burn `MaxDeliver` retries.
- Unrecoverable goroutine failures cancel `workerCtx` and trigger orderly drain (`OutboxRelay` -> `ServeHealth` -> `natsClient` -> `pool`).

## Config / Env Vars
- Consumes `config.Config` (`services/pkg/config/config.go`, `infra/.env.example`):
  - **Core**: `APP_ENV`, `LOG_LEVEL`, `SHUTDOWN_TIMEOUT` (default `30s` for workers)
  - **Database**: `DATABASE_URL`, `DB_MAX_CONNS`, `DB_MIN_CONNS`, `DB_STATEMENT_TIMEOUT`, `DB_REQUIRE_TLS`
  - **NATS / Outbox**: `NATS_URL`, `NATS_STREAM_NAME` (`NUSTVERSE_EVENTS`), `NATS_SUBJECT_PREFIX` (`nustverse`), `NATS_CONNECT_TIMEOUT`, `OUTBOX_POLL_INTERVAL` (`500ms`), `OUTBOX_BATCH_SIZE` (`50`)
  - **Storage**: `STORAGE_PROVIDER`, `STORAGE_ENDPOINT`, `STORAGE_PUBLIC_ENDPOINT`, `STORAGE_REGION`, `STORAGE_USE_SSL`, `STORAGE_ACCESS_KEY`, `STORAGE_SECRET_KEY`, `STORAGE_QUARANTINE_BUCKET`, `STORAGE_CLEAN_BUCKET`
  - **ClamAV**: `CLAMAV_ADDR` (`clamav:3310`), `CLAMAV_DIAL_TIMEOUT` (`5s`), `CLAMAV_SCAN_TIMEOUT` (`90s`), `CLAMAV_CHUNK_SIZE` (`65536`)
- Worker-specific env vars parsed by `loadWorkerRuntimeConfig()`:
  - `HEALTH_ADDR` (default `":8080"`)
  - `WORKER_CONCURRENCY` (default `4`, `1..32`)
  - `FILE_CHECK_JOB_LEASE` (default `3m`)
  - `FILE_CHECK_SWEEP_INTERVAL` (default `30s`)
  - `FILE_CHECK_ACK_WAIT` (default `3m`)
  - `FILE_CHECK_MAX_DELIVER` (default `5`)
  - `MAX_FILE_SIZE_MB` (default `25`, `1..25`)
  - `MAX_EXTRACT_PAGES` (default `50`, `1..50`)
  - `TITLE_SIMILARITY_MIN` (default `0.60`, `0.60..1.00`).

## Test Notes
- Smoke & lifecycle tests (`main_test.go`):
  - `loadWorkerRuntimeConfig` rejects `WORKER_CONCURRENCY=0`, `FILE_CHECK_JOB_LEASE=0s`, `MAX_FILE_SIZE_MB=26`, `MAX_EXTRACT_PAGES=51`, and `TITLE_SIMILARITY_MIN=0.50`, and verifies defaults match `infra/.env.example` (`MaxFileBytes == 26214400`, `MaxExtractPages == 50`, `SimilarityMin == 0.60`).
  - Fails fast (`run` returns error) when `CLAMAV_ADDR`, `DATABASE_URL`, `NATS_URL`, or `STORAGE_*` buckets are invalid/unset, while succeeding without `SUPABASE_JWT_SECRET`, `SUPABASE_AUTH_HOOK_SECRET`, or `SMTP_*`.
  - Cancelling `ctx` marks `/readyz` `503 draining`, stops claiming new jobs, waits for active `JobRunner` work to finish while `/readyz` stays reachable, flushes `OutboxRelay`, shuts down health server, closes NATS/DB pools, and exits with zero leaked goroutines.
