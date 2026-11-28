# `services/resource/cmd/server/main.go`

## Purpose
Application entrypoint for the `resource` HTTP microservice (`UPL1-8`, `RES1-7`, `CHK7`, `MOD5`, `NOTF6`, `PER4`, `SEC3-8`, `REL1`, `REL3`, `MNT1`). Wires environment configuration, structured JSON logging (`log/slog`), PostgreSQL 17.12 connection pooling (`nustverse_backend` least-privilege role), Redis rate-limiting/actor-cache client, Supabase JWT verifier, provider-agnostic object storage client (`MinIO` or `Azure Blob`), NATS JetStream publisher and transactional `OutboxRelay`, repositories, domain services, HTTP handlers, and Chi router, then coordinates concurrent HTTP serving and outbox relaying with Kubernetes-compatible readiness draining and graceful shutdown.

**Architectural & Contradiction Reconciliation**:
- **Canonical entrypoint (`services/resource/cmd/server/main.go`)**: Supersedes the earlier thin-draft `services/resource/cmd/main.go` (`infra/docker/service.Dockerfile`, `blueprint/CHECKLIST.md`, `services/resource/go.mod.md`). Replaces `go.uber.org/zap`, `pkg/db.Connect`, `pkg/minio`, `pkg/nats`, and service-local `internal/config` with `log/slog`, `services/pkg/config.Load("resource")`, `services/pkg/db.NewPool`, `services/pkg/storage.NewClient`, and `services/pkg/events` (`Client` + `OutboxRelay`).
- **Graceful drain ordering (`OutboxRelay` outlives `http.Server` drain)**: Derives `relayCtx` from `context.WithoutCancel(ctx)` rather than the `SIGINT`/`SIGTERM`-cancelled `errgroup` context so `OutboxRelay` keeps flushing newly committed `public.event_outbox` rows while `srv.Shutdown(shutdownCtx)` drains in-flight submission/report HTTP requests, stopping only after `srv.Shutdown` finishes.
- **Least-privilege DB role (`AGENTS.md`, `docs/database/application-schema.md`)**: Connects via `DATABASE_URL` as a dedicated backend role (`nustverse_backend`), never bypassing user authorization with `SUPABASE_SERVICE_ROLE_KEY`. (Note: submitted SRS/AGENTS proposed a NestJS modular monolith; this blueprint implements Go 1.24 microservices against the same Supabase PostgreSQL 17.12 schema.)

## Imports
- `context`
- `crypto/tls`
- `errors`
- `fmt`
- `log/slog`
- `net`
- `net/http`
- `os`
- `os/signal`
- `syscall`
- `time`
- `github.com/redis/go-redis/v9`
- `golang.org/x/sync/errgroup`
- `github.com/nustverse/nustverse/services/pkg/config`
- `github.com/nustverse/nustverse/services/pkg/db`
- `github.com/nustverse/nustverse/services/pkg/events`
- `github.com/nustverse/nustverse/services/pkg/middleware`
- `github.com/nustverse/nustverse/services/pkg/storage`
- `github.com/nustverse/nustverse/services/pkg/telemetry`
- `github.com/nustverse/nustverse/services/resource/internal/handler`
- `github.com/nustverse/nustverse/services/resource/internal/repository`
- `github.com/nustverse/nustverse/services/resource/internal/router`
- `github.com/nustverse/nustverse/services/resource/internal/service`

## Exported Structs, Interfaces & Functions
```go
package main

// version is injected at build time via -ldflags "-X main.version=..." in service.Dockerfile.
var version = "dev"

func main()
```

Internal helpers:
```go
func run(ctx context.Context) error
func newRedisClient(ctx context.Context, cfg config.RedisConfig) (*redis.Client, error)
```

## Connections to Other Files
- Loads `config.Config` via `services/pkg/config/config.go` (`config.Load("resource")`).
- Initializes logger via `middleware.NewLogger("resource", cfg.Server.Env, cfg.Server.LogLevel)` (`services/pkg/middleware/logging.go`).
- Connects to PostgreSQL 17.12 via `db.NewPool` (`services/pkg/db/postgres.go`).
- Initializes `middleware.NewVerifier` (`services/pkg/middleware/auth.go`) and `middleware.NewLimiter(rdb, cfg.Redis, logger, middleware.WithTrustProxy(cfg.Server.TrustProxy))` (`services/pkg/middleware/ratelimit.go`).
- Initializes `storage.NewClient` (`services/pkg/storage/storage.go`) dispatching to `services/pkg/storage/minio.go` or `services/pkg/storage/azureblob.go`.
- Initializes `events.NewClient`, calls `EnsureStream`, and constructs `events.NewOutboxRelay(pool, natsClient, cfg.NATS, logger)` (`services/pkg/events/nats.go`, `services/pkg/events/outbox.go`).
- Registers `postgres`, `redis`, and `nats` readiness checks via `handler.NewHealthChecker(version, pool, rdb, natsClient, logger)` (`services/resource/internal/handler/health.go` -> `services/pkg/telemetry/health.go`).
- Instantiates:
  - Repositories: `repository.NewResourceRepo(pool)`, `repository.NewInteractionRepo(pool)` (`services/resource/internal/repository/{resource,interaction}_repo.go`)
  - Services: `service.NewUploadService(resRepo, store, cfg.Storage, logger)`, `service.NewResourceService(resRepo, intRepo, store, cfg.Storage, logger)` (`services/resource/internal/service/{upload,resource}_service.go`)
  - Handlers: `handler.NewUploadHandler(uploadSvc)`, `handler.NewResourceHandler(resourceSvc)`, `handler.NewInteractionHandler(resourceSvc)` (`services/resource/internal/handler/{upload,resource,interaction}.go`)
- Builds HTTP handler tree via `router.New(router.Dependencies{...})` (`services/resource/internal/router/router.go`).
- Built as a static binary by `infra/docker/service.Dockerfile` (`SERVICE=resource`, `HEALTH_PORT=8082`) and `services/resource/Dockerfile`; routed behind Kong (`infra/kong/kong.yml` -> `http://resource:8082`); orchestrated by `infra/docker-compose.yml` and `infra/k8s/keda-and-hpa.yml`.

## Endpoints / Logic Owned
- **Startup Sequence (`run`)**:
  1. Calls `config.Load("resource")`; returns wrapped error to `main()` (which exits with code `1`) on invalid config, including missing `DATABASE_URL`/`NATS_URL`/JWT verifier settings, `STORAGE_QUARANTINE_BUCKET == STORAGE_CLEAN_BUCKET`, `UPLOAD_URL_TTL <= 0 || UPLOAD_URL_TTL > 10m` (`UPL4`), or `DOWNLOAD_URL_TTL <= 0 || DOWNLOAD_URL_TTL > 5m` (`RES2`). Does NOT require `SUPABASE_AUTH_HOOK_SECRET`, `CLAMAV_ADDR`, or `SMTP_*`.
  2. Initializes structured `slog.Logger` (`middleware.NewLogger`) and sets `slog.SetDefault(logger)`.
  3. Logs `cfg.Redacted()` at `debug` level (never prints DB passwords, storage keys, JWT secrets, or Redis passwords).
  4. Opens bounded startup context (`15 * time.Second`):
     - Connects `db.NewPool(startupCtx, cfg.Database)` and verifies connectivity (`Ping`).
     - Initializes `newRedisClient(startupCtx, cfg.Redis)` (configures `TLSConfig` when `REDIS_TLS=true`, pings Redis; returns `nil, nil` only when `REDIS_ADDR == ""` in `local` tests so `Limiter` falls back cleanly).
     - Initializes `middleware.NewVerifier(startupCtx, cfg.Auth, pool, rdb, logger)`.
     - Initializes `storage.NewClient(startupCtx, cfg.Storage)`.
     - Initializes `events.NewClient(startupCtx, cfg.NATS, logger)` and calls `natsClient.EnsureStream(startupCtx)` so `NUSTVERSE_EVENTS` (`nustverse.>`) exists before relaying `resource.check_requested` or `resource.status_changed`.
  5. Registers `healthChecker := handler.NewHealthChecker(version, pool, rdb, natsClient, logger)`.
  6. Wires repositories -> services -> handlers -> `router.New(router.Dependencies{Config: cfg, Logger: logger, Verifier: verifier, Limiter: limiter, Health: healthChecker, Upload: uploadHandler, Resource: resourceHandler, Interaction: interactionHandler})`.
  7. Constructs `http.Server` bound to `net.JoinHostPort(cfg.Server.Host, cfg.Server.Port)` (default `0.0.0.0:8082`) with `ReadHeaderTimeout: 5 * time.Second`, `ReadTimeout: cfg.Server.ReadTimeout` (`15s`), `WriteTimeout: cfg.Server.WriteTimeout` (`30s`), `IdleTimeout: 60 * time.Second`, and `MaxHeaderBytes: 1 << 20`.
  8. Creates `outboxRelay := events.NewOutboxRelay(pool, natsClient, cfg.NATS, logger)`.
- **Concurrent Runtime & Graceful Shutdown Lifecycle**:
  - Traps `SIGINT` and `SIGTERM` via `sigCtx, stop := signal.NotifyContext(ctx, syscall.SIGINT, syscall.SIGTERM)`.
  - Creates independent `relayCtx, cancelRelay := context.WithCancel(context.WithoutCancel(ctx))` and coordinates `http.Server` + `OutboxRelay` with `errgroup`:
    1. Goroutine 1 runs `srv.ListenAndServe()` (`http.ErrServerClosed` treated as `nil`).
    2. Goroutine 2 runs `outboxRelay.Run(relayCtx)` (relays `public.event_outbox` rows inserted by `app_private.enqueue_workflow_event()` triggers).
    3. Shutdown watcher waits on `<-sigCtx.Done()` (or unexpected server error):
       - Calls `healthChecker.SetDraining(true)` so `/readyz` immediately returns `503 draining`.
       - Calls `srv.Shutdown(shutdownCtx)` bounded by `cfg.Server.ShutdownTimeout` (default `15 * time.Second`) so active submissions/downloads complete.
       - Calls `cancelRelay()` only **after** `srv.Shutdown` completes so final committed `event_outbox` rows from draining requests still publish to NATS before exit.
  - Cleanup `defer` closes `verifier.Close()`, `natsClient.Close()`, `rdb.Close()` (if non-nil), and `pool.Close()`.

## Data / DB Tables & Functions Touched
- None directly in `cmd/server/main.go`; passes `*db.Pool` to:
  - `middleware.Verifier`: reads `auth.users` (`id`, `email`, `email_confirmed_at`), `public.profiles` (`id`, `programme_id`, `admission_year`, `suspended_at`), `public.user_roles` (`user_id`, `role_code`).
  - `events.OutboxRelay`: reads/updates `public.event_outbox` (`id`, `topic`, `entity_id`, `payload`, `created_at`, `delivered_at`) for `resource.check_requested` and `resource.status_changed`.
  - `repository.ResourceRepo` & `repository.InteractionRepo`: read/write `public.resources`, `public.resource_revisions`, `public.resource_files`, `public.resource_tags`, `public.upload_sessions`, `public.upload_daily_usage`, `public.resource_submissions`, `public.file_check_jobs`, `public.bookmarks`, `public.helpful_votes`, `public.resource_reports`, `public.resource_downloads`, `public.catalogue_requests`, `public.audit_log`, `public.platform_settings`, `public.tags`, `public.resource_duplicate_flags`, `public.profile_directory`, `public.course_offerings`, `public.courses`, `public.schools`, `public.terms`, `public.instructors`, `public.resource_types`, and execute `app_private.submit_resource(uuid, uuid, uuid, uuid)` and `app_private.edit_contribution(uuid, uuid, text, text, uuid[])`.

## Error Handling
- Startup configuration, PostgreSQL, Redis (when `REDIS_ADDR` is configured), Storage, JWKS/Auth, or NATS stream initialization errors return wrapped errors to `main()`, which logs one structured `slog.Error` record (never logging DSNs, keys, or secrets per `SEC8`) and calls `os.Exit(1)`.
- HTTP server failures other than `http.ErrServerClosed` cancel shutdown and initiate orderly draining (`cancelRelay()` after server stop).
- `OutboxRelay` absorbs transient NATS errors internally with bounded exponential backoff (`500ms` -> `10s`) rather than crashing the HTTP API pod (`REL1`, `REL3`).

## Config / Env Vars
- Consumes `config.Config` (`services/pkg/config/config.go`, `infra/.env.example`):
  - Server: `APP_ENV`, `HOST` (default `0.0.0.0`), `PORT` (default `8082`, fallback `RS_PORT`), `LOG_LEVEL`, `CORS_ALLOWED_ORIGINS`, `TRUST_PROXY`, `READ_TIMEOUT`, `WRITE_TIMEOUT`, `SHUTDOWN_TIMEOUT`
  - Database: `DATABASE_URL`, `DB_MAX_CONNS`, `DB_MIN_CONNS`, `DB_STATEMENT_TIMEOUT`, `DB_REQUIRE_TLS`
  - Auth: `SUPABASE_URL`, `SUPABASE_JWKS_URL`, `SUPABASE_JWT_ISSUER`, `SUPABASE_JWT_AUDIENCE`, `SUPABASE_JWT_SECRET` (local HS256 fallback), `JWKS_CACHE_TTL`, `STATUS_CACHE_TTL`
  - Redis: `REDIS_ADDR`, `REDIS_PASSWORD`, `REDIS_DB`, `REDIS_TLS`, `REDIS_KEY_PREFIX`, `RATE_LIMIT_RPM`
  - NATS / Outbox: `NATS_URL`, `NATS_STREAM_NAME`, `NATS_SUBJECT_PREFIX`, `NATS_CONNECT_TIMEOUT`, `OUTBOX_POLL_INTERVAL`, `OUTBOX_BATCH_SIZE`
  - Storage: `STORAGE_PROVIDER`, `STORAGE_ENDPOINT`, `STORAGE_PUBLIC_ENDPOINT`, `STORAGE_REGION`, `STORAGE_USE_SSL`, `STORAGE_ACCESS_KEY`, `STORAGE_SECRET_KEY`, `STORAGE_QUARANTINE_BUCKET`, `STORAGE_CLEAN_BUCKET`, `UPLOAD_URL_TTL` (`<= 10m`), `DOWNLOAD_URL_TTL` (`<= 5m`).

## Test Notes
- Smoke & lifecycle tests (`main_test.go`):
  - Fails fast (`run` returns error) when `STORAGE_QUARANTINE_BUCKET == STORAGE_CLEAN_BUCKET`, `UPLOAD_URL_TTL > 10m`, `DOWNLOAD_URL_TTL > 5m`, or `DATABASE_URL` / `NATS_URL` is missing.
  - Succeeds without requiring `SUPABASE_AUTH_HOOK_SECRET`, `CLAMAV_ADDR`, or `SMTP_*`.
  - Cancelling `ctx` marks `/readyz` draining (`503`), drains active HTTP requests via `srv.Shutdown`, lets `OutboxRelay` flush pending outbox messages until `srv.Shutdown` returns, then closes NATS/Redis/DB pools cleanly with zero goroutine leaks.
