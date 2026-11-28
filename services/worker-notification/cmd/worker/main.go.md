# `services/worker-notification/cmd/worker/main.go`

## Purpose
Application entrypoint for the `worker-notification` background worker (`NOTF1-6`, `REL1`, `REL3`, `MNT1`, `SEC7`, `SEC8`). Wires environment configuration, structured JSON logging (`log/slog`), PostgreSQL 17.12 connection pooling (`nustverse_backend` least-privilege role), NATS JetStream consumer (`NUSTVERSE_EVENTS`), SMTP email client (`net/smtp` + `crypto/tls`), delivery repository, workflow `EventHandler`, daily moderator `DigestScheduler`, and the `/healthz` + `/readyz` HTTP probe server, then coordinates concurrent execution with readiness draining and graceful shutdown.

**Architectural & Contradiction Reconciliation**:
- **Canonical entrypoint (`services/worker-notification/cmd/worker/main.go`)**: Consolidates the worker blueprint under `services/worker-notification/` matching `blueprint/CHECKLIST.md`, `infra/docker/service.Dockerfile` (`SERVICE=worker-notification`), and `infra/k8s/keda-and-hpa.yml` (`worker-notification-scaler`), superseding the earlier draft path `services/notification-worker/cmd/main.go` (and eliminating `go.uber.org/zap`, `gopkg.in/gomail.v2`, and legacy `NOTIFICATION_EVENTS` push consumers).
- **Complete `HandlerConfig` & `SchedulerConfig` env wiring (`infra/.env.example.md`)**: Parses all tuning variables required by `event_handler.go` and `digest.go`, including `MAX_EMAIL_ATTEMPTS` (`5`), `SWEEP_BATCH_SIZE` (`50`), `EMAIL_CLAIM_LEASE` (`60s`), `MaxAckPending`, `FetchBatch`, and `FetchMaxWait`.
- **Graceful probe-drain ordering**: Derives `healthCtx` separately from `workerCtx` so `/readyz` immediately transitions to `503 draining` on `SIGINT`/`SIGTERM` and stays reachable while `EventHandler` and `DigestScheduler` drain in-flight DB transactions and SMTP sends, shutting down the health server only after worker goroutines exit.
- **No `OutboxRelay` in notification worker**: `public.event_outbox` rows are relayed by state producers (`resource`, `moderation-search`, `worker-file-check`); `worker-notification` consumes `nustverse.resource.status_changed` from JetStream and manages email retries in `public.email_deliveries`.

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
- `github.com/nustverse/nustverse/services/pkg/telemetry`
- `github.com/nustverse/nustverse/services/worker-notification/internal/consumer`
- `github.com/nustverse/nustverse/services/worker-notification/internal/mailer`
- `github.com/nustverse/nustverse/services/worker-notification/internal/repository`
- `github.com/nustverse/nustverse/services/worker-notification/internal/scheduler`

## Exports
```go
package main

// version is injected at build time via -ldflags "-X main.version=..." in service.Dockerfile.
var version = "dev"

func main()
```

Internal helpers:
```go
type notificationRuntimeConfig struct {
	HealthAddr       string
	Concurrency      int
	AckWait          time.Duration
	MaxDeliver       int
	MaxAckPending    int
	FetchBatch       int
	FetchMaxWait     time.Duration
	EmailSweepEvery  time.Duration
	DigestHourLocal  int
	DigestCheckEvery time.Duration
	DigestTimezone   string
	MaxEmailAttempts int
	SweepBatchSize   int
	ClaimLease       time.Duration
}

func run(ctx context.Context) error
func loadRuntimeConfig() (notificationRuntimeConfig, error)
```

## Connections to Other Files
- Loads `config.Config` via `services/pkg/config/config.go` (`config.Load("worker-notification")`, enforcing `Database`, `NATS`, and `SMTP.Host`/`SMTP.FromAddress` invariants without requiring `SUPABASE_JWT_SECRET` or `STORAGE_*`).
- Initializes structured logger via `middleware.NewLogger("worker-notification", cfg.Server.Env, cfg.Server.LogLevel)` (`services/pkg/middleware/logging.go`).
- Connects to PostgreSQL 17.12 via `db.NewPool` (`services/pkg/db/postgres.go`).
- Initializes `events.NewClient` and calls `EnsureStream` (`services/pkg/events/nats.go`) so durable pull consumer `"worker-notification"` subscribes to `nustverse.resource.status_changed`.
- Initializes:
  - `repository.NewDeliveryRepo(pool)` (`services/worker-notification/internal/repository/delivery_repo.go`)
  - `mailer.NewSMTPMailer(cfg.SMTP, logger)` (`services/worker-notification/internal/mailer/smtp.go`)
  - `consumer.NewEventHandler(repo, smtpMailer, natsClient, handlerCfg, logger)` (`services/worker-notification/internal/consumer/event_handler.go`)
  - `scheduler.NewDigestScheduler(repo, smtpMailer, schedulerCfg, logger)` (`services/worker-notification/internal/scheduler/digest.go`)
- Registers `postgres` and `nats` readiness checks in `telemetry.NewChecker("worker-notification", version, logger, ...)` and runs `telemetry.ServeHealth` (`services/pkg/telemetry/health.go`).
- Built as a static binary by `infra/docker/service.Dockerfile` (`SERVICE=worker-notification`, `HEALTH_PORT=8080`) and scaled by KEDA JetStream lag rules in `infra/k8s/keda-and-hpa.yml` (`minReplicaCount: 1`, `maxReplicaCount: 4`).

## Endpoints / Logic Owned
- **Startup Sequence (`run`)**:
  1. Calls `config.Load("worker-notification")` and `loadRuntimeConfig()`; returns wrapped error to `main()` (`os.Exit(1)`) on invalid values (e.g., missing `DATABASE_URL`/`NATS_URL`/`SMTP_HOST`/`SMTP_FROM_ADDR`, `DIGEST_HOUR_LOCAL` outside `0..23`, invalid `DIGEST_TIMEZONE`, or non-positive durations/batch sizes).
  2. Initializes `slog.Logger` (`middleware.NewLogger`) and sets `slog.SetDefault(logger)`; logs `cfg.Redacted()` at `debug` level.
  3. Opens a bounded `15 * time.Second` startup context to initialize `db.Pool` and `events.Client` (calling `EnsureStream(startupCtx)`).
  4. Registers `telemetry.NewChecker("worker-notification", version, logger, telemetry.PingerCheck("postgres", 2*time.Second, pool), telemetry.PingerCheck("nats", 2*time.Second, natsClient))`.
  5. Instantiates `DeliveryRepo`, `SMTPMailer`, `EventHandler` (passing `HandlerConfig`), and `DigestScheduler` (passing `SchedulerConfig`, validating `time.LoadLocation(runtimeCfg.DigestTimezone)`).
- **Concurrent Runtime & Graceful Shutdown Lifecycle**:
  - Traps `SIGINT` and `SIGTERM` via `sigCtx, stop := signal.NotifyContext(ctx, syscall.SIGINT, syscall.SIGTERM)`.
  - Coordinates three goroutines using independent `healthCtx` and `workerCtx` (`context.WithoutCancel(ctx)` for `healthCtx` until workers drain):
    1. `telemetry.ServeHealth(healthCtx, runtimeCfg.HealthAddr, healthChecker, logger)` exposing `/healthz` and `/readyz` on `:8080`.
    2. `eventHandler.Run(workerCtx)` running `Concurrency` (`4`) pull-consumer workers on durable `"worker-notification"` (`nustverse.resource.status_changed`) to persist `public.notifications` inbox entries (`NOTF1`, `NOTF3`, `NOTF4`) and enqueue/send `public.email_deliveries` (`NOTF2`, `NOTF6`).
    3. `digestScheduler.Run(workerCtx)` sweeping due `public.email_deliveries` retries (`sent_at IS NULL AND available_at <= now() AND attempts < MaxEmailAttempts`) and triggering daily moderator queue summary digests (`NOTF3`) in `DigestTimezone` (`Asia/Karachi`, default `09:00` local) using `UNIQUE NULLS NOT DISTINCT (user_id, kind, event_id, digest_date)` so multi-replica workers never double-send.
  - On `SIGINT`/`SIGTERM`:
    1. Calls `healthChecker.SetDraining(true)` so `/readyz` immediately returns `503 {"status":"draining"}`.
    2. Cancels `workerCtx` so `EventHandler` stops fetching new NATS batches and `DigestScheduler` stops starting new ticks, allowing in-flight DB transactions and SMTP deliveries to finish within `cfg.Server.ShutdownTimeout` (default `15s`).
    3. Cancels `healthCtx` after workers finish (or shutdown timeout expires), closes `natsClient.Close()` and `pool.Close()`, and exits cleanly.

## Data / DB Tables & Functions Touched
- None directly in `cmd/worker/main.go`; passes `*db.Pool` to `repository.DeliveryRepo`:
  - Reads/writes `public.notifications` (`id`, `user_id`, `event_id`, `kind`, `created_at`, `read_at`) and `public.email_deliveries` (`id`, `user_id`, `event_id`, `kind`, `digest_date`, `attempts`, `available_at`, `sent_at`, `last_error`).
  - Reads `public.notification_preferences` (`user_id`, `email_enabled`), `public.course_follows` (`user_id`, `course_id`), `public.resources` (`id`, `uploader_id`, `offering_id`, `title`), `public.course_offerings` (`id`, `course_id`), `public.courses` (`id`, `code`, `title`), `public.moderator_scopes` (`user_id`, `programme_id`), `public.programme_courses` (`programme_id`, `course_id`), `public.user_roles` (`user_id`, `role_code`), `public.moderation_queue` (view: `resource_id`, `course_id`, `pending_since`, `escalation_at`), `public.audit_log` (`entity_type`, `entity_id`, `reason`, `created_at`), `public.event_outbox` (`id`, `topic`, `entity_id`, `payload`), `public.profiles` (`id`, `display_name`, `suspended_at`), and `auth.users` (`id`, `email`, `email_confirmed_at`).

## Error Handling
- Missing/invalid startup config, invalid `DIGEST_TIMEZONE`, PostgreSQL connection failure, or NATS stream setup failure logs a single structured `slog.Error` (never printing `DATABASE_URL` or `SMTP_PASS` per `SEC8`) and exits with code `1`.
- Transient SMTP failures never crash the worker; failed deliveries remain recorded in `public.email_deliveries` (`attempts`, `available_at`, `last_error`) for bounded backoff retries by `DigestScheduler`.
- Fatal unexpected errors in any runtime goroutine trigger cancellation of sibling goroutines and orderly drain before returning non-zero.

## Config / Env Vars
- Consumes `config.Config` (`services/pkg/config/config.go`, `infra/.env.example`):
  - Core: `APP_ENV`, `LOG_LEVEL`, `SHUTDOWN_TIMEOUT` (default `15s`)
  - Database: `DATABASE_URL`, `DB_MAX_CONNS`, `DB_MIN_CONNS`, `DB_STATEMENT_TIMEOUT`, `DB_REQUIRE_TLS`
  - NATS: `NATS_URL`, `NATS_STREAM_NAME` (`NUSTVERSE_EVENTS`), `NATS_SUBJECT_PREFIX` (`nustverse`), `NATS_CONNECT_TIMEOUT`
  - SMTP: `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM_ADDR`, `SMTP_FROM_NAME`, `SMTP_USE_TLS`, `APP_BASE_URL`
- Worker-specific env vars parsed by `loadRuntimeConfig()`:
  - `HEALTH_ADDR` (default `":8080"`)
  - `WORKER_CONCURRENCY` (default `4`, clamped `1..32`)
  - `NOTIFICATION_ACK_WAIT` (default `30s`)
  - `NOTIFICATION_MAX_DELIVER` (default `5`)
  - `NOTIFICATION_MAX_ACK_PENDING` (default `Concurrency * 8`)
  - `NOTIFICATION_FETCH_BATCH` (default `16`)
  - `NOTIFICATION_FETCH_MAX_WAIT` (default `5s`)
  - `EMAIL_SWEEP_INTERVAL` (default `30s`)
  - `DIGEST_HOUR_LOCAL` (default `9`, `0..23`)
  - `DIGEST_CHECK_INTERVAL` (default `1m`)
  - `DIGEST_TIMEZONE` (default `"Asia/Karachi"`)
  - `MAX_EMAIL_ATTEMPTS` (default `5`)
  - `SWEEP_BATCH_SIZE` (default `50`)
  - `EMAIL_CLAIM_LEASE` (default `60s`).

## Test Notes
- Smoke & lifecycle tests (`main_test.go`):
  - `loadRuntimeConfig` rejects `DIGEST_HOUR_LOCAL=24`, `DIGEST_HOUR_LOCAL=-1`, invalid `DIGEST_TIMEZONE`, `MAX_EMAIL_ATTEMPTS=0`, or `EMAIL_CLAIM_LEASE=0s`, and verifies defaults match `infra/.env.example`.
  - Fails fast (`run` returns error) when `SMTP_HOST`, `SMTP_FROM_ADDR`, `DATABASE_URL`, or `NATS_URL` is unset, while succeeding without `SUPABASE_JWT_SECRET` or `STORAGE_*`.
  - Cancelling `ctx` marks `/readyz` draining (`503`), stops pulling new NATS messages, waits for active delivery/digest iteration to complete while `/readyz` stays reachable as draining, shuts down health server, closes NATS/DB pools, and exits cleanly with zero leaked goroutines.
