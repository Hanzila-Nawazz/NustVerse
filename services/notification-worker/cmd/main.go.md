# `services/notification-worker/cmd/main.go`

## Purpose
Application entrypoint for the NustVerse asynchronous notification background worker (`NOTF1-6`, `REL1`, `REL3`, `MNT1`, `SEC8`). Initializes configuration, structured JSON logging, PostgreSQL connection pooling, NATS JetStream consumer, SMTP email transport, delivery repository, workflow event handler, daily moderator digest/retry scheduler, and the `/healthz` + `/readyz` HTTP probe server, coordinating concurrent execution and graceful shutdown on `SIGINT`/`SIGTERM`.

**Architectural & Contradiction Reconciliation**:
- **Canonical directory**: As established in `services/notification-worker/Dockerfile.md`, `infra/docker/service.Dockerfile`, `infra/k8s/keda-and-hpa.yml`, and `services/worker-notification/cmd/worker/main.go.md`, the canonical blueprint path for this entrypoint is `services/worker-notification/cmd/worker/main.go`. `services/notification-worker/cmd/main.go` is the earlier thin-draft path (still referenced by `services/go.work` and `infra/docker-compose.yml`). Both paths must implement the exact contract below until directory naming is consolidated.
- **Fixes 5 contradictions from the earlier thin stub**:
  1. **Pull consumer on `NUSTVERSE_EVENTS` (not push consumer on `NOTIFICATION_EVENTS`)**: Subscribes with durable pull consumer `"worker-notification"` on unified stream **`NUSTVERSE_EVENTS`** filtered to subject **`nustverse.resource.status_changed`** (`events.TopicResourceStatusChanged` via `services/pkg/events/nats.go`), matching `infra/k8s/keda-and-hpa.yml` (`worker-notification-scaler`).
  2. **Includes `DigestScheduler` (`NOTF3`, `REL3`)**: Launches the periodic `public.email_deliveries` retry sweeper (`EMAIL_SWEEP_INTERVAL=30s`) and daily `09:00 Asia/Karachi` moderator queue summary generator alongside the NATS consumer.
  3. **Includes `/healthz` + `/readyz` HTTP probe server (`HEALTH_ADDR=:8080`)**: Runs `telemetry.ServeHealth` with `postgres` and `nats` dependency checks and `SetDraining(true)` on shutdown, matching `services/notification-worker/Dockerfile.md` and `infra/docker/service.Dockerfile`.
  4. **Uses `log/slog` JSON logging and `errgroup`** (not `go.uber.org/zap` or ad-hoc goroutine pools).
  5. **No `workflow_events` outbox relay in notification worker**: `public.event_outbox` (`20261125000600`) is relayed to NATS JetStream by the state-producing services (`services/resource`, `services/moderation-search`, and `services/worker-file-check`) via `services/pkg/events/outbox.go`. This worker consumes `nustverse.resource.status_changed` from JetStream and owns durable SMTP retries via `public.email_deliveries`.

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
- `github.com/nustverse/nustverse/services/notification-worker/internal/config` (or `services/pkg/config` in consolidated `services/worker-notification/cmd/worker/main.go`)
- `github.com/nustverse/nustverse/services/pkg/db`
- `github.com/nustverse/nustverse/services/pkg/events`
- `github.com/nustverse/nustverse/services/pkg/middleware`
- `github.com/nustverse/nustverse/services/pkg/telemetry`
- `github.com/nustverse/nustverse/services/worker-notification/internal/consumer` (or `notification-worker/internal/worker` if module tree is kept)
- `github.com/nustverse/nustverse/services/worker-notification/internal/mailer`
- `github.com/nustverse/nustverse/services/worker-notification/internal/repository`
- `github.com/nustverse/nustverse/services/worker-notification/internal/scheduler`

## Exported Structs, Interfaces & Functions
```go
package main

// version is injected at build time via -ldflags "-X main.version=..."
var version = "dev"

func main()
```

Internal helpers:
```go
func run(ctx context.Context) error
func exitCode(err error) int
```

Canonical runtime wiring mirrors `services/worker-notification/cmd/worker/main.go`:
```go
// In main():
//   ctx := context.Background()
//   if err := run(ctx); err != nil {
//       slog.Error("worker exited with error", "error", err)
//       os.Exit(1)
//   }
```

## Connections to Other Files
- Loads and validates worker + DB + NATS + SMTP settings from `services/notification-worker/internal/config/config.go` (canonical equivalent: `config.Load("worker-notification")` in `services/pkg/config/config.go` + `loadRuntimeConfig()` in `services/worker-notification/cmd/worker/main.go`).
- Initializes structured JSON logger via `middleware.NewLogger("worker-notification", cfg.Base.AppEnv, cfg.Base.LogLevel)` (`services/pkg/middleware/logging.go`).
- Opens PostgreSQL pool via `db.NewPool(startupCtx, cfg.Base.Database)` (`services/pkg/db/postgres.go`).
- Connects NATS JetStream and provisions `NUSTVERSE_EVENTS` via `events.NewClient` + `EnsureStream` (`services/pkg/events/nats.go`).
- Wires persistence, email transport, consumer, and scheduler (canonical implementations in `services/worker-notification/internal/`, mapped from legacy `services/notification-worker/internal/`):
  - `repository.NewDeliveryRepo(pool)` (`services/worker-notification/internal/repository/delivery_repo.go`)
  - `mailer.NewSMTPMailer(cfg.Base.SMTP, logger)` (`services/worker-notification/internal/mailer/smtp.go`)
  - `consumer.NewEventHandler(repo, smtpMailer, natsClient, handlerCfg, logger)` (`services/worker-notification/internal/consumer/event_handler.go`)
  - `scheduler.NewDigestScheduler(repo, smtpMailer, schedulerCfg, logger)` (`services/worker-notification/internal/scheduler/digest.go`)
- Registers `postgres` and `nats` checks on `telemetry.NewChecker` and serves `/healthz` + `/readyz` via `telemetry.ServeHealth` (`services/pkg/telemetry/health.go`).
- Built by `services/notification-worker/Dockerfile` and `infra/docker/service.Dockerfile`; scaled by `infra/k8s/keda-and-hpa.yml` (`minReplicaCount: 1`, `maxReplicaCount: 4`).

## Endpoints / Logic Owned
- **Startup Sequence (`run`)**:
  1. Calls `config.Load()` (never requires `SUPABASE_JWT_SECRET` or `STORAGE_*`); logs validation errors without printing credentials and exits `1` on failure.
  2. Constructs `slog.Logger` and sets `slog.SetDefault(logger)`; logs `cfg.Redacted()` at `debug` level.
  3. Creates a bounded `15 * time.Second` `startupCtx`:
     - Opens `db.NewPool(startupCtx, cfg.Base.Database)` (runs `pool.Ping` check).
     - Opens `events.NewClient(startupCtx, cfg.Base.NATS, logger)` and calls `natsClient.EnsureStream(startupCtx)` (`NUSTVERSE_EVENTS`, `LimitsPolicy`, subjects `nustverse.>`).
  4. Registers `healthChecker := telemetry.NewChecker("worker-notification", version, logger, telemetry.PingerCheck("postgres", 2*time.Second, pool), telemetry.PingerCheck("nats", 2*time.Second, natsClient))`.
  5. Instantiates `DeliveryRepo`, `SMTPMailer`, `EventHandler`, and `DigestScheduler` (validating `time.LoadLocation(cfg.Worker.DigestTimezone)`).
- **Concurrent Runtime Lifecycle (`errgroup`)**:
  - Traps `SIGINT` and `SIGTERM` via `signal.NotifyContext(ctx, syscall.SIGINT, syscall.SIGTERM)`.
  - Launches three coordinated goroutines:
    1. `telemetry.ServeHealth(healthCtx, cfg.Worker.HealthAddr, healthChecker, logger)` serving `GET /healthz` and `GET /readyz` on `:8080`.
    2. `eventHandler.Run(workerCtx)` running `cfg.Worker.Concurrency` (default `4`) JetStream pull-consumer workers on durable `"worker-notification"` (`nustverse.resource.status_changed`) to create `public.notifications` rows (`NOTF1`, `NOTF3`, `NOTF4`) and enqueue/send `changes_requested`/`rejected` emails (`NOTF2`, `NOTF6`).
    3. `digestScheduler.Run(workerCtx)` sweeping pending `public.email_deliveries` rows every `EMAIL_SWEEP_INTERVAL` (`30s`) and enqueuing daily moderator queue digests at `DIGEST_HOUR_LOCAL` (`9`) in `DIGEST_TIMEZONE` (`Asia/Karachi`, `NOTF3`).
- **Graceful Shutdown Sequence**:
  1. Signal triggers `sigCtx.Done()` -> immediately calls `healthChecker.SetDraining(true)` so `/readyz` returns `503 {"status":"draining"}`.
  2. Cancels `workerCtx` so `EventHandler` stops fetching new NATS batches and `DigestScheduler` stops starting new ticks, waiting up to `cfg.Worker.ShutdownTimeout` (`15s`) for active DB transactions and SMTP sends to finish.
  3. Cancels `healthCtx` to shut down the probe HTTP server cleanly.
  4. Closes `natsClient.Close()` and `pool.Close()` in reverse initialization order.

## Data / DB Tables & Functions Touched
- None directly; injects `*db.Pool` into `DeliveryRepo`, which accesses:
  - Writes/updates `public.notifications` (`id`, `user_id`, `event_id`, `kind`, `created_at`, `read_at`) and `public.email_deliveries` (`id`, `user_id`, `event_id`, `kind`, `digest_date`, `attempts`, `available_at`, `sent_at`, `last_error`).
  - Reads `public.notification_preferences` (`user_id`, `email_enabled`), `public.course_follows` (`user_id`, `course_id`), `public.event_outbox` (`id`, `topic`, `entity_id`, `payload`), `public.moderation_queue` (`resource_id`, `course_id`, `pending_since`, `escalation_at`), `public.moderator_scopes` (`user_id`, `programme_id`), `public.programme_courses` (`programme_id`, `course_id`), `public.user_roles` (`user_id`, `role_code`), `public.profiles` (`id`, `display_name`, `suspended_at`), `auth.users` (`id`, `email`, `email_confirmed_at`), `public.resources` (`id`, `uploader_id`, `offering_id`, `title`), `public.course_offerings` (`id`, `course_id`), `public.courses` (`id`, `code`, `title`), and `public.audit_log` (`entity_type`, `entity_id`, `reason`, `created_at`).

## Error Handling
- Invalid config, unreachable PostgreSQL, invalid `DIGEST_TIMEZONE`, or NATS stream setup failure logs a single structured error (redacting `DATABASE_URL` and `SMTP_PASS` per `SEC8`) and returns non-zero (`os.Exit(1)`).
- Transient SMTP failures never crash the worker process: `EventHandler` and `DigestScheduler` persist retry state on `public.email_deliveries` (`attempts`, `available_at`, `last_error`) and ack/complete safely without duplicate inbox writes.
- `context.Canceled` during normal `SIGINT`/`SIGTERM` shutdown exits `0`; an unexpected fatal error in any `errgroup` goroutine cancels sibling goroutines and exits `1`.

## Config / Env
- Consumes `config.Config` via `services/notification-worker/internal/config/config.go` (or `services/pkg/config/config.go` + `loadRuntimeConfig()`):
  - Core: `APP_ENV`, `LOG_LEVEL`, `SHUTDOWN_TIMEOUT` (`15s`), `HEALTH_ADDR` (`:8080`)
  - Database: `DATABASE_URL`, `DB_MAX_CONNS`, `DB_MIN_CONNS`, `DB_STATEMENT_TIMEOUT`, `DB_REQUIRE_TLS`
  - NATS: `NATS_URL`, `NATS_STREAM_NAME` (`NUSTVERSE_EVENTS`), `NATS_SUBJECT_PREFIX` (`nustverse`), `NATS_CONNECT_TIMEOUT`
  - SMTP: `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER` (fallback `SMTP_USERNAME`), `SMTP_PASS` (fallback `SMTP_PASSWORD`), `SMTP_FROM_ADDR` (fallback `SMTP_FROM`), `SMTP_FROM_NAME`, `SMTP_USE_TLS`, `APP_BASE_URL`
  - Worker / Digest: `WORKER_CONCURRENCY` (`4`), `NOTIFICATION_ACK_WAIT` (`30s`), `NOTIFICATION_MAX_DELIVER` (`5`), `EMAIL_SWEEP_INTERVAL` (`30s`), `DIGEST_HOUR_LOCAL` (`9`), `DIGEST_CHECK_INTERVAL` (`1m`), `DIGEST_TIMEZONE` (`Asia/Karachi`)

## Test Notes
- Smoke & lifecycle tests (`main_test.go`):
  - Fails fast (`exit 1`) when `DATABASE_URL`, `NATS_URL`, `SMTP_HOST`, or `SMTP_FROM_ADDR` is missing, or `DIGEST_TIMEZONE` is invalid.
  - Does NOT require `SUPABASE_JWT_SECRET` or `STORAGE_*` environment variables.
  - Cancelling `ctx` sets `/readyz` to `503 draining`, drains active `EventHandler` and `DigestScheduler` iterations within `SHUTDOWN_TIMEOUT`, closes NATS and DB pools, and exits without leaked goroutines.
- Local runtime verification: start with local Supabase PostgreSQL (`127.0.0.1:54322`), local Mailpit (`127.0.0.1:54324` / SMTP), and NATS JetStream; verify `GET http://127.0.0.1:8080/healthz` and `/readyz` return `200 OK`.
