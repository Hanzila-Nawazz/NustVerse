# `services/notification-worker/internal/config/config.go`

## Purpose
Loads, validates, defaults, and redacts configuration for the asynchronous notification background worker (`NOTF1-6`, `REL3`, `SEC7`, `SEC8`). Bridges worker-specific runtime/SMTP/digest settings with shared platform configuration (`services/pkg/config/config.go`), resolving all contradictions from the earlier thin stub.

**Architectural & Contradiction Reconciliation**:
- **Canonical location**: `blueprint/CHECKLIST.md`, `infra/docker/service.Dockerfile`, `infra/k8s/keda-and-hpa.yml`, and `services/worker-notification/cmd/worker/main.go` consolidate notification worker code under `services/worker-notification/`, where shared config lives in `services/pkg/config/config.go` (`config.Load("worker-notification")`) and worker tuning is loaded in `cmd/worker/main.go`. This document defines the complete `config.Config` contract if `services/notification-worker/internal/config/config.go` is kept during module consolidation.
- **Fixes 6 contradictions from the earlier thin stub**:
  1. **No `JWT_SECRET` or Object Storage requirement**: Background notification workers do not serve user HTTP routes or access MinIO/Azure Blob; startup validation MUST NOT require `SUPABASE_JWT_SECRET`, `MINIO_*`, or `STORAGE_*`.
  2. **Canonical `SMTPConfig` fields & env keys (`smtp.go.md`, `worker-notification/cmd/worker/main.go.md`)**: Replaces `SMTPUsername`/`SMTPPassword`/`SMTPFrom` with structured `SMTPConfig` (`Host`, `Port`, `Username`, `Password`, `FromAddress`, `FromName`, `UseTLS`, `AppBaseURL`) reading `SMTP_USER` (fallback `SMTP_USERNAME`), `SMTP_PASS` (fallback `SMTP_PASSWORD`), `SMTP_FROM_ADDR` (fallback `SMTP_FROM` parsed via `net/mail.ParseAddress`), `SMTP_FROM_NAME`, `SMTP_USE_TLS`, and `APP_BASE_URL` (needed for notification deep links).
  3. **Local vs Hosted TLS (`DATABASE_PROGRESS.md`, `local-development.md`)**: Enforces `DB_REQUIRE_TLS=true` (`sslmode=require`) and `SMTP_USE_TLS=true` in `staging`/`production`, while `APP_ENV=local` allows local Supabase PostgreSQL (`127.0.0.1:54322`) and Mailpit/Inbucket (`127.0.0.1:54324`) without TLS.
  4. **Canonical NATS stream (`NUSTVERSE_EVENTS`)**: `NATSConfig.StreamName` defaults to `"NUSTVERSE_EVENTS"` and `SubjectPrefix` defaults to `"nustverse"` (not `"NOTIFICATION_EVENTS"`).
  5. **Worker concurrency & daily digest tuning (`NOTF3`, `digest.go.md`)**: Replaces `WorkerPoolSize: 2` with `Concurrency` (`WORKER_CONCURRENCY`, default `4`, clamped `1..32`) plus `HealthAddr` (`:8080`), `AckWait` (`30s`), `MaxDeliver` (`5`), `EmailSweepEvery` (`30s`), `DigestHourLocal` (`9`), `DigestCheckEvery` (`1m`), `DigestTimezone` (`"Asia/Karachi"`), `MaxEmailAttempts` (`5`), `SweepBatchSize` (`50`), `ClaimLease` (`60s`), and `ShutdownTimeout` (`15s`).
  6. **Multi-error validation & safe redaction (`SEC8`, `AGENTS.md`)**: Aggregates all missing/invalid fields via `errors.Join` and exposes `Redacted()` masking `DATABASE_URL` password, `NATS_URL` credentials, and `SMTP_PASS`.

## Imports
- `errors`
- `fmt`
- `net`
- `net/mail`
- `net/url`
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
	AckWait          time.Duration // env: NOTIFICATION_ACK_WAIT, default 30s
	MaxDeliver       int           // env: NOTIFICATION_MAX_DELIVER, default 5
	EmailSweepEvery  time.Duration // env: EMAIL_SWEEP_INTERVAL, default 30s
	DigestHourLocal  int           // env: DIGEST_HOUR_LOCAL, default 9 (0..23)
	DigestCheckEvery time.Duration // env: DIGEST_CHECK_INTERVAL, default 1m
	DigestTimezone   string        // env: DIGEST_TIMEZONE, default "Asia/Karachi"
	MaxEmailAttempts int           // env: MAX_EMAIL_ATTEMPTS, default 5 (>= 1)
	SweepBatchSize   int           // env: SWEEP_BATCH_SIZE, default 50 (1..500)
	ClaimLease       time.Duration // env: EMAIL_CLAIM_LEASE, default 60s
	ShutdownTimeout  time.Duration // env: SHUTDOWN_TIMEOUT, default 15s
}

type Config struct {
	Base   pkgconfig.Config // AppEnv, LogLevel, Database, NATS, SMTP (no Auth/Storage requirement)
	Worker WorkerConfig
}

func Load() (Config, error)
func (c Config) Validate() error
func (c Config) Redacted() map[string]any
```

Internal helpers:
```go
func envOrDefault(key, fallback string) string
func firstNonEmptyEnv(keys ...string) string
func parseIntEnv(key string, fallback int) (int, error)
func parseBoolEnv(key string, fallback bool) (bool, error)
func parseDurationEnv(key string, fallback time.Duration) (time.Duration, error)
func parseFromAddress(rawAddr, rawLegacyFrom, defaultName string) (addr, name string, err error)
```

## Connections to Other Files
- Embeds/composes `DatabaseConfig`, `NATSConfig`, and `SMTPConfig` from `services/pkg/config/config.go` (`config.Load("worker-notification")` is the canonical equivalent in `services/worker-notification/`).
- Consumed at process startup by `services/notification-worker/cmd/main.go` (and aligns field-for-field with `services/worker-notification/cmd/worker/main.go`).
- Supplies:
  - `DatabaseConfig` -> `services/pkg/db/postgres.go` (`NewPool`)
  - `NATSConfig` -> `services/pkg/events/nats.go` (`NewClient`, `EnsureStream`)
  - `SMTPConfig` -> `services/worker-notification/internal/mailer/smtp.go` (`NewSMTPMailer`)
  - `WorkerConfig` -> `services/worker-notification/internal/consumer/event_handler.go` (`HandlerConfig`), `services/worker-notification/internal/scheduler/digest.go` (`SchedulerConfig`), and `services/pkg/telemetry/health.go` (`ServeHealth`)
- Env keys align with `services/notification-worker/Dockerfile`, `infra/.env.example`, `infra/docker-compose.yml`, and `infra/k8s/keda-and-hpa.yml`.

## Endpoints / Logic Owned
- **Multi-Error Validation (`Load`, `Validate`)**:
  - Collects all missing or invalid settings using `errors.Join` so operators see every misconfiguration at once.
  - **Database validation**: requires non-empty `DATABASE_URL` with `postgres://` or `postgresql://` scheme; enforces TLS (`sslmode=require`/`verify-full` or `DB_REQUIRE_TLS=true`) whenever `APP_ENV` is `staging` or `production`.
  - **NATS validation**: requires non-empty `NATS_URL`, non-empty `NATS_STREAM_NAME` (default `"NUSTVERSE_EVENTS"`), and valid `NATS_SUBJECT_PREFIX` (default `"nustverse"`).
  - **SMTP validation (`NOTF2`, `NOTF3`)**:
    - Requires non-empty `SMTP_HOST`, valid `SMTP_PORT` (`1..65535`, default `587`), and valid `SMTP_FROM_ADDR` (validated via `net/mail.ParseAddress`, falling back to `SMTP_FROM` legacy format `"NustVerse <noreply@nustverse.local>"`).
    - Requires `SMTP_USER` and `SMTP_PASS` in `staging`/`production` (optional only in `APP_ENV=local` for unauthenticated Mailpit dev inbox).
    - Requires `APP_BASE_URL` with `http://` or `https://` scheme (`https://` in `production`), defaulting to `"http://127.0.0.1:3000"` in `APP_ENV=local`.
  - **Worker & Digest bounds**:
    - `HealthAddr`: valid `host:port` (or `:port`) via `net.SplitHostPort`.
    - `Concurrency`: `1..32` (default `4`).
    - `AckWait >= 5s`, `MaxDeliver` in `1..20`, `EmailSweepEvery >= 5s`, `DigestCheckEvery >= 10s`, `ClaimLease >= 15s`, `ShutdownTimeout >= 5s`.
    - `DigestHourLocal`: `0..23` (default `9`).
    - `DigestTimezone`: validates `time.LoadLocation(c.Worker.DigestTimezone)` succeeds at startup (catching missing `tzdata` in container images immediately rather than at `09:00`).
    - `MaxEmailAttempts >= 1` (default `5`, matching `ClaimDueEmailDeliveries` `attempts < 5`).
- **Credential Redaction (`Redacted`, `SEC8`)**:
  - Parses `DATABASE_URL` and `NATS_URL` via `net/url` to mask embedded passwords (`***`), masks `SMTP.Password` (`"***"` when non-empty, `""` when empty), and returns non-secret operational values (`app_env`, `smtp_host`, `smtp_port`, `smtp_use_tls`, `concurrency`, `digest_timezone`, `digest_hour_local`).

## Data / DB Tables & Functions Touched
- None directly; aligns retry and timezone settings with `public.email_deliveries` (`attempts`, `available_at`, `digest_date`) in `supabase/migrations/20261125000600_create_notifications.sql` and `public.platform_settings` (`upload_timezone = 'Asia/Karachi'`) in `supabase/migrations/20261125000200_create_users_and_roles.sql`.

## Error Handling
- Invalid integers, durations, malformed `APP_BASE_URL` / `SMTP_FROM_ADDR`, unknown IANA `DIGEST_TIMEZONE`, or missing required `DATABASE_URL` / `NATS_URL` / `SMTP_HOST` return descriptive joined errors **without echoing secret values**.
- Startup caller logs the error and terminates cleanly with exit code `1`.

## Config / Env
- **Core & Database**:
  - `APP_ENV` (`local` | `staging` | `production`, default `local`)
  - `LOG_LEVEL` (`debug` | `info` | `warn` | `error`, default `info`)
  - `DATABASE_URL`, `DB_MAX_CONNS`, `DB_MIN_CONNS`, `DB_STATEMENT_TIMEOUT`, `DB_REQUIRE_TLS`
- **NATS**:
  - `NATS_URL`, `NATS_STREAM_NAME` (default `NUSTVERSE_EVENTS`), `NATS_SUBJECT_PREFIX` (default `nustverse`), `NATS_CONNECT_TIMEOUT` (default `5s`)
- **SMTP**:
  - `SMTP_HOST`, `SMTP_PORT` (default `587`)
  - `SMTP_USER` (fallback `SMTP_USERNAME`), `SMTP_PASS` (fallback `SMTP_PASSWORD`)
  - `SMTP_FROM_ADDR` (fallback `SMTP_FROM`), `SMTP_FROM_NAME` (default `NustVerse`)
  - `SMTP_USE_TLS` (default `true` except `APP_ENV=local` default `false`)
  - `APP_BASE_URL` (e.g. `https://nustverse.example.com`, local default `http://127.0.0.1:3000`)
- **Worker & Digest Scheduler**:
  - `HEALTH_ADDR` (default `":8080"`)
  - `WORKER_CONCURRENCY` (default `4`, `1..32`)
  - `NOTIFICATION_ACK_WAIT` (default `30s`)
  - `NOTIFICATION_MAX_DELIVER` (default `5`)
  - `EMAIL_SWEEP_INTERVAL` (default `30s`)
  - `DIGEST_HOUR_LOCAL` (default `9`, `0..23`)
  - `DIGEST_CHECK_INTERVAL` (default `1m`)
  - `DIGEST_TIMEZONE` (default `"Asia/Karachi"`)
  - `MAX_EMAIL_ATTEMPTS` (default `5`)
  - `SWEEP_BATCH_SIZE` (default `50`)
  - `EMAIL_CLAIM_LEASE` (default `60s`)
  - `SHUTDOWN_TIMEOUT` (default `15s`)

## Test Notes
- Unit tests (`config_test.go`):
  - Minimal valid local env (`DATABASE_URL`, `NATS_URL`, `SMTP_HOST`, `SMTP_FROM_ADDR`) succeeds without `SUPABASE_JWT_SECRET` or `STORAGE_*` and applies defaults (`Concurrency=4`, `DigestHourLocal=9`, `DigestTimezone="Asia/Karachi"`, `StreamName="NUSTVERSE_EVENTS"`).
  - Supports legacy `SMTP_USERNAME`/`SMTP_PASSWORD`/`SMTP_FROM` fallbacks when canonical `SMTP_USER`/`SMTP_PASS`/`SMTP_FROM_ADDR` are unset, preferring canonical keys when both are present.
  - Rejects `DIGEST_HOUR_LOCAL=24`, `DIGEST_TIMEZONE="Mars/Olympus"`, `WORKER_CONCURRENCY=0`, invalid `SMTP_FROM_ADDR`, and non-TLS `DATABASE_URL` when `APP_ENV=production` in a single joined error.
  - Verifies `Redacted()` never contains `SMTP_PASS` or the database password from `DATABASE_URL`.
