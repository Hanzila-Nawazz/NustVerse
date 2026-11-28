# `services/file-check-worker/internal/config/config.go`

## Purpose
Loads, validates, defaults, and redacts configuration for the asynchronous file-check worker (`CHK1-7`, `UPL2`, `UPL6`, `REL3`, `SEC8`). Bridges the worker's local configuration entrypoint with the shared platform config (`services/pkg/config/config.go`), resolving all contradictions from the earlier stub.

**Architectural & Contradiction Reconciliation**:
- **Canonical directory**: `blueprint/CHECKLIST.md`, `infra/docker/service.Dockerfile`, `infra/k8s/keda-and-hpa.yml`, and `services/worker-file-check/cmd/worker/main.go` use `services/worker-file-check/`, where shared configuration lives in `services/pkg/config/config.go` (`config.Load("worker-file-check")`) and worker runtime tuning lives in `cmd/worker/main.go`. This file documents the worker-scoped `config.Config` contract if retained under `services/file-check-worker/internal/config/config.go` (or unified into `services/worker-file-check/`).
- **Fixes 4 contradictions from the earlier stub**:
  1. **Provider-agnostic storage (`AGENTS.md` / `PROJECT_CONTEXT.md`)**: Replaces hardcoded `MINIO_*` assumptions in `pkg_config.Base` with `StorageConfig` supporting both `minio` (local dev) and `azure_blob` (production AKS), enforcing distinct `quarantine` and `clean` buckets (`CHK7`, `SEC5`).
  2. **No `JWT_SECRET` requirement on workers**: Background workers consume NATS JetStream and PostgreSQL and do not serve user JWT routes; `JWTSecret` must NOT be required by `worker-file-check` startup validation.
  3. **Local vs Hosted PostgreSQL TLS (`DATABASE_PROGRESS.md`, `local-development.md`)**: `DB_REQUIRE_TLS` is enforced in `staging`/`production` (`sslmode=require` against hosted Supabase), while `APP_ENV=local` allows local Supabase PostgreSQL (`127.0.0.1:54322`) without TLS.
  4. **Canonical env names & defaults**: Uses `CLAMAV_ADDR` (with fallback alias `CLAMAV_ADDRESS` for legacy Compose compatibility), `WORKER_CONCURRENCY` (default `4`, clamped `1..32`, replacing `WorkerPoolSize: 2`), `HEALTH_ADDR` (`:8080`), `NATS_STREAM_NAME` (`NUSTVERSE_EVENTS`), `MaxFileBytes` (`26214400` = `25 MiB` per `UPL2`/`CHK1` and `resource_files.byte_size` CHECK), `MaxExtractPages` (`50` per `CHK5`), `MaxRetryAttempts` (`4` total = 1 initial + 3 retries per `CHK6` and `file_check_jobs.attempts` CHECK), and `SimilarityMin` (`0.60` per `CHK4` and `resource_duplicate_flags.similarity` CHECK).

## Imports
- `errors`
- `fmt`
- `net`
- `os`
- `strconv`
- `strings`
- `time`
- `github.com/nustverse/nustverse/services/pkg/config`

## Exported Structs, Interfaces & Functions
```go
package config

type WorkerConfig struct {
	HealthAddr       string        // env: HEALTH_ADDR, default ":8080"
	Concurrency      int           // env: WORKER_CONCURRENCY, default 4 (1..32)
	JobLease         time.Duration // env: FILE_CHECK_JOB_LEASE, default 3m
	SweepInterval    time.Duration // env: FILE_CHECK_SWEEP_INTERVAL, default 30s
	AckWait          time.Duration // env: FILE_CHECK_ACK_WAIT, default 3m
	MaxDeliver       int           // env: FILE_CHECK_MAX_DELIVER, default 5 (JetStream redeliveries)
	MaxJobAttempts   int16         // fixed/validated <= 4 (1 initial + 3 retries per CHK6 & SQL CHECK)
	MaxFileBytes     int64         // env: MAX_FILE_SIZE_MB (default 25 -> 26214400 bytes, UPL2/CHK1)
	MaxExtractPages  int           // env: MAX_EXTRACT_PAGES, default 50 (1..50, CHK5)
	SimilarityMin    float32       // env: TITLE_SIMILARITY_MIN, default 0.60 (0.60..1.0, CHK4)
	ShutdownTimeout  time.Duration // env: SHUTDOWN_TIMEOUT, default 30s
}

type Config struct {
	Base   pkgconfig.Config // Database, NATS, Storage, ClamAV, AppEnv, LogLevel (no Auth JWT requirement)
	Worker WorkerConfig
}

func Load() (Config, error)
func (c Config) Validate() error
func (c Config) Redacted() map[string]any
```

Internal helpers:
```go
func envOrDefault(key, fallback string) string
func parseDurationEnv(key string, fallback time.Duration) (time.Duration, error)
func parseIntEnv(key string, fallback int) (int, error)
func parseFloat32Env(key string, fallback float32) (float32, error)
```

## Connections to Other Files
- Embeds/composes shared configuration structs (`DatabaseConfig`, `NATSConfig`, `StorageConfig`, `ClamAVConfig`) from `services/pkg/config/config.go`.
- Consumed by `services/worker-file-check/cmd/worker/main.go` (and `services/file-check-worker/cmd/main.go`) at process startup.
- Supplies:
  - `DatabaseConfig` -> `services/pkg/db/postgres.go` (`NewPool`)
  - `NATSConfig` -> `services/pkg/events/nats.go` (`NewClient`) and `services/pkg/events/outbox.go` (`OutboxRelay`)
  - `StorageConfig` -> `services/pkg/storage/storage.go` (`NewClient` -> MinIO or Azure Blob)
  - `ClamAVConfig` -> `services/worker-file-check/internal/scanner/clamav.go` (`NewClamAVClient`)
  - `WorkerConfig` -> `services/worker-file-check/internal/consumer/job_runner.go` (`RunnerConfig`) and `services/pkg/telemetry/health.go` (`ServeHealth`)
- Env keys align with `infra/.env.example`, `infra/docker-compose.yml`, and `infra/k8s/keda-and-hpa.yml`.

## Endpoints / Logic Owned
- **Multi-Error Aggregation (`Load`, `Validate`)**:
  - Collects ALL missing or invalid environment variables into one joined error (`errors.Join`) rather than failing on only the first bad variable.
  - **ClamAV address resolution**: reads `CLAMAV_ADDR` first, falling back to `CLAMAV_ADDRESS` if unset, and validates `net.SplitHostPort` succeeds with non-empty host and numeric port (default `"clamav:3310"` only when `APP_ENV=local`; required explicitly in `staging`/`production`).
  - **Constraint-Aligned Bounds**:
    - `MaxFileBytes` (`MAX_FILE_SIZE_MB * 1024 * 1024`): must be `> 0` and `<= 26214400` (`25 MiB`), matching `public.resource_files` `CHECK (byte_size BETWEEN 1 AND 26214400)`.
    - `MaxExtractPages`: must be `1..50`, matching `CHK5` and `public.resource_files` `CHECK (extracted_pages BETWEEN 0 AND 50)`.
    - `SimilarityMin`: must be `0.60..1.00`, matching `CHK4` and `public.resource_duplicate_flags` `CHECK (similarity BETWEEN 0.6 AND 1)`.
    - `MaxJobAttempts`: clamped/validated at `4` (`1` initial + `3` retries per `CHK6`, matching `public.file_check_jobs` `CHECK (attempts BETWEEN 0 AND 4)`).
    - `Concurrency`: `1..32` (default `4`).
    - `Storage.QuarantineBucket` != `Storage.CleanBucket` (`CHK7`, `SEC5`).
    - `AckWait >= JobLease` or bounded `>= 2m` (`CHK5`: normal 25 MiB check completes within 2 minutes).
- **Safe Secret Redaction (`Redacted`, `SEC8`, `AGENTS.md`)**:
  - Returns structured log-safe summary masking `DATABASE_URL` userinfo/password (`***`), `STORAGE_SECRET_KEY` (`***`), and `NATS_URL` credentials while exposing non-secret operational settings (`app_env`, `storage_provider`, `clamav_addr`, `concurrency`, `max_file_bytes`).

## Data / DB Tables & Functions Touched
- None directly; enforces application bounds matching `public.resource_files`, `public.file_check_jobs`, and `public.resource_duplicate_flags` constraints in `supabase/migrations/20261125000300_create_resource_uploads.sql`.

## Error Handling
- Invalid durations (`FILE_CHECK_JOB_LEASE=abc`), out-of-range integers (`MAX_FILE_SIZE_MB=100`, `MAX_EXTRACT_PAGES=60`, `WORKER_CONCURRENCY=0`), invalid `TITLE_SIMILARITY_MIN=0.3`, identical quarantine/clean bucket names, or missing `DATABASE_URL`/`NATS_URL`/`CLAMAV_ADDR` return descriptive errors without echoing secret values.
- Startup caller logs the validation error and exits with code `1`.

## Config / Env
- **Worker-specific**:
  - `HEALTH_ADDR` (default `":8080"`)
  - `WORKER_CONCURRENCY` (default `4`, `1..32`)
  - `FILE_CHECK_JOB_LEASE` (default `3m`)
  - `FILE_CHECK_SWEEP_INTERVAL` (default `30s`)
  - `FILE_CHECK_ACK_WAIT` (default `3m`)
  - `FILE_CHECK_MAX_DELIVER` (default `5`)
  - `MAX_FILE_SIZE_MB` (default `25`, max `25`)
  - `MAX_EXTRACT_PAGES` (default `50`, `1..50`)
  - `TITLE_SIMILARITY_MIN` (default `0.60`, `0.60..1.0`)
  - `SHUTDOWN_TIMEOUT` (default `30s`)
- **ClamAV**:
  - `CLAMAV_ADDR` (or legacy alias `CLAMAV_ADDRESS`, e.g., `clamav:3310` or `127.0.0.1:3310`)
  - `CLAMAV_DIAL_TIMEOUT` (default `5s`), `CLAMAV_SCAN_TIMEOUT` (default `90s`), `CLAMAV_CHUNK_SIZE` (default `65536`)
- **Shared Core**:
  - `APP_ENV`, `LOG_LEVEL`
  - `DATABASE_URL`, `DB_MAX_CONNS`, `DB_MIN_CONNS`, `DB_STATEMENT_TIMEOUT`, `DB_REQUIRE_TLS`
  - `NATS_URL`, `NATS_STREAM_NAME`, `NATS_SUBJECT_PREFIX`, `NATS_CONNECT_TIMEOUT`, `OUTBOX_POLL_INTERVAL`, `OUTBOX_BATCH_SIZE`
  - `STORAGE_PROVIDER` (`minio` | `azure_blob`), `STORAGE_ENDPOINT`, `STORAGE_PUBLIC_ENDPOINT`, `STORAGE_REGION`, `STORAGE_USE_SSL`, `STORAGE_ACCESS_KEY`, `STORAGE_SECRET_KEY`, `STORAGE_QUARANTINE_BUCKET`, `STORAGE_CLEAN_BUCKET`

## Test Notes
- Unit tests (`config_test.go`):
  - Valid minimal env with `STORAGE_PROVIDER=minio` and `CLAMAV_ADDR=clamav:3310` succeeds and applies defaults (`Concurrency=4`, `MaxFileBytes=26214400`, `MaxExtractPages=50`, `SimilarityMin=0.60`); does NOT require `SUPABASE_JWT_SECRET`.
  - Accepts `CLAMAV_ADDRESS` fallback when `CLAMAV_ADDR` is unset, preferring `CLAMAV_ADDR` when both are set.
  - Rejects `MAX_FILE_SIZE_MB=26`, `MAX_EXTRACT_PAGES=51`, `TITLE_SIMILARITY_MIN=0.5`, `WORKER_CONCURRENCY=0`, and `STORAGE_QUARANTINE_BUCKET == STORAGE_CLEAN_BUCKET` in a single aggregated error.
  - Rejects non-TLS `DATABASE_URL` when `APP_ENV=production` / `DB_REQUIRE_TLS=true`.
  - Verifies `Redacted()` never contains raw database password or `STORAGE_SECRET_KEY`.
