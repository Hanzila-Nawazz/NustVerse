# `services/moderation-search/cmd/server/main.go`

## Purpose
Canonical application entrypoint for the `moderation-search` HTTP microservice (`MOD1-7`, `SRCH1-9`, `NOTF1-6`, `ADM3`, `ADM5`, `PER1`, `PER4`, `REL1`, `REL3`, `SEC3-8`, `MNT1`). Wires environment configuration, structured JSON logging (`log/slog`), PostgreSQL 17.12 connection pooling (`nustverse_backend` least-privilege role), Redis rate-limiting/actor-cache client, Supabase JWT verifier (`JWKS` + local `HS256` fallback), provider-agnostic object storage client (`MinIO` or `Azure Blob` for permanent admin deletion cleanup), NATS JetStream publisher and transactional `OutboxRelay`, repositories (`ModerationRepo`, `SearchRepo`, `NotificationRepo`), domain services, HTTP handlers, readiness health checker, and Chi router, then coordinates concurrent HTTP serving and outbox relaying with Kubernetes-compatible readiness draining and graceful shutdown.

**Architectural & Contradiction Reconciliation**:
- **Canonical entrypoint (`services/moderation-search/cmd/server/main.go`)**: Built as `./cmd/server` by `infra/docker/service.Dockerfile` (`SERVICE=moderation-search`, `HEALTH_PORT=8083`) and `infra/docker-compose.yml` (`:8083`), superseding the earlier `services/moderation-search/cmd/main.go` draft (`blueprint/CHECKLIST.md`).
- **Health checker & TLS/host wiring**: Uses `handler.NewHealthChecker(version, pool, rdb, natsClient, logger)` (`services/moderation-search/internal/handler/health.go`) instead of raw `telemetry.NewChecker`, enables TLS (`MinVersion: tls.VersionTLS12`) in `newRedisClient` when `REDIS_TLS=true`, binds `net.JoinHostPort(cfg.Server.Host, cfg.Server.Port)` (default `0.0.0.0:8083`, `PORT` with `MS_PORT` fallback), and passes `middleware.WithTrustProxy(cfg.Server.TrustProxy)` to `middleware.NewLimiter`.
- **Graceful drain ordering (`OutboxRelay` outlives `http.Server` drain)**: Derives `relayCtx` from `context.WithoutCancel(ctx)` rather than the `SIGINT`/`SIGTERM`-cancelled `errgroup` context so `OutboxRelay` continues flushing `public.event_outbox` rows committed by in-flight moderation reviews while `srv.Shutdown(shutdownCtx)` drains active HTTP connections, cancelling `relayCtx` only after `srv.Shutdown` completes.
- **Consolidated audit & catalogue-request ownership**: Passes `Audit: nil` to `router.New` (`services/moderation-search/internal/router/router.go`) because global `GET /api/v1/admin/audit-logs` and `/api/v1/catalogue/requests/*` are owned by `services/identity-catalogue`, while per-resource audit history is embedded in `ModerationHandler.GetDetail` (`GET /api/v1/moderation/resources/{id}`).
- **Least-privilege DB role & Go microservices baseline (`AGENTS.md`, `docs/database/application-schema.md`)**: Connects via `DATABASE_URL` as `nustverse_backend` (never `SUPABASE_SERVICE_ROLE_KEY` bypass). *(Note: submitted SRS/AGENTS proposed a NestJS modular monolith; this blueprint implements Go 1.24 microservices against the same Supabase PostgreSQL 17.12 schema.)*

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
- `strconv`
- `strings`
- `syscall`
- `time`
- `github.com/redis/go-redis/v9`
- `golang.org/x/sync/errgroup`
- `github.com/nustverse/nustverse/services/moderation-search/internal/handler`
- `github.com/nustverse/nustverse/services/moderation-search/internal/repository`
- `github.com/nustverse/nustverse/services/moderation-search/internal/router`
- `github.com/nustverse/nustverse/services/moderation-search/internal/service`
- `github.com/nustverse/nustverse/services/pkg/config`
- `github.com/nustverse/nustverse/services/pkg/db`
- `github.com/nustverse/nustverse/services/pkg/events`
- `github.com/nustverse/nustverse/services/pkg/middleware`
- `github.com/nustverse/nustverse/services/pkg/storage`

## Exports
```go
package main

// version is injected at build time via -ldflags "-X main.version=..." in infra/docker/service.Dockerfile.
var version = "dev"

func main()
```

Internal helpers:
```go
func run(ctx context.Context) error
func newRedisClient(ctx context.Context, cfg config.RedisConfig) (*redis.Client, error)
func parseSearchLogNoResults() (bool, error)
```

## Connections to Other Files
- Loads and validates `config.Config` via `services/pkg/config/config.go` (`config.Load("moderation-search")`).
- Initializes structured JSON logger via `middleware.NewLogger("moderation-search", cfg.Server.Env, cfg.Server.LogLevel)` (`services/pkg/middleware/logging.go`).
- Connects to PostgreSQL 17.12 via `db.NewPool(startupCtx, cfg.Database)` (`services/pkg/db/postgres.go`).
- Initializes `middleware.NewVerifier(startupCtx, cfg.Auth, pool, rdb, logger)` (`services/pkg/middleware/auth.go`) and `middleware.NewLimiter(rdb, cfg.Redis, logger, middleware.WithTrustProxy(cfg.Server.TrustProxy))` (`services/pkg/middleware/ratelimit.go`).
- Initializes `storage.NewClient(startupCtx, cfg.Storage)` (`services/pkg/storage/storage.go`, dispatching to `minio.go` or `azureblob.go`) so `ModerationService` can remove clean and quarantine objects during permanent administrator resource deletion (`ADM3`).
- Initializes `events.NewClient(startupCtx, cfg.NATS, logger)`, calls `natsClient.EnsureStream(startupCtx)`, and constructs `events.NewOutboxRelay(pool, natsClient, cfg.NATS, logger)` (`services/pkg/events/nats.go`, `services/pkg/events/outbox.go`) so moderation transitions written to `public.event_outbox` relay promptly to NATS JetStream (`nustverse.resource.status_changed`).
- Builds `*telemetry.Checker` (`postgres`, `redis`, `nats` checks) via `handler.NewHealthChecker(version, pool, rdb, natsClient, logger)` (`services/moderation-search/internal/handler/health.go` -> `services/pkg/telemetry/health.go`).
- Instantiates and wires:
  - Repositories: `repository.NewModerationRepo(pool)` (`moderation_repo.go`), `repository.NewSearchRepo(pool)` (`search_repo.go`), `repository.NewNotificationRepo(pool)` (`notification_repo.go`).
  - Services: `service.NewModerationService(modRepo, store, logger)` (`moderation_service.go`), `service.NewSearchService(searchRepo, logNoResults, logger)` (`search_service.go`), `service.NewNotificationService(notifRepo, logger)` (`notification_service.go`).
  - Handlers: `handler.NewModerationHandler(modSvc)` (`moderation.go`), `handler.NewSearchHandler(searchSvc)` (`search.go`), `handler.NewNotificationHandler(notifSvc)` (`notification.go`).
- Builds HTTP handler tree via `router.New(router.Dependencies{...})` (`services/moderation-search/internal/router/router.go`).
- Built as a static `CGO_ENABLED=0` binary by `infra/docker/service.Dockerfile` (`SERVICE=moderation-search`, `HEALTH_PORT=8083`) and `services/moderation-search/Dockerfile`; routed behind Kong (`infra/kong/kong.yml` -> `http://moderation-search:8083`); orchestrated by `infra/docker-compose.yml` and `infra/k8s/keda-and-hpa.yml`.

## Endpoints / Logic Owned
*(Process entrypoint — mounts all routes via `services/moderation-search/internal/router/router.go` and listens on `net.JoinHostPort(cfg.Server.Host, cfg.Server.Port)`, default `0.0.0.0:8083`:)*
- **Mounted Surface Summary**:
  - **Probes (no user JWT, no rate limit)**: `GET /healthz`, `GET /readyz`.
  - **Search (`Authenticate + RequireCompleteProfile + SearchIPPolicy(60/min)`)**: `GET /api/v1/search`, `GET /api/v1/search/suggestions` (`DefaultIPPolicy`).
  - **Notifications & Course Follows (`Authenticate + RequireCompleteProfile + DefaultIPPolicy`)**: `GET /api/v1/me/notifications`, `GET /api/v1/me/notifications/unread-count`, `POST /api/v1/me/notifications/{id}/read`, `POST /api/v1/me/notifications/read-all`, `GET/PUT /api/v1/me/notification-preferences`, `GET /api/v1/me/course-follows`, `PUT/DELETE /api/v1/courses/{id}/follow`.
  - **Moderation (`RequireAnyRole("moderator", "administrator")`)**: `GET /api/v1/moderation/queue`, `GET /api/v1/moderation/resources/{id}`, `POST /api/v1/moderation/resources/{id}/review`.
  - **Administrator (`RequireRole("administrator")`)**: `GET /api/v1/admin/moderation/escalated`, `GET /api/v1/admin/resources/hidden`, `DELETE /api/v1/admin/resources/{id}`, `GET /api/v1/admin/no-result-queries`.
- **Startup Sequence (`run`)**:
  1. Calls `config.Load("moderation-search")` and `parseSearchLogNoResults()`; returns a wrapped error to `main()` (which logs once and calls `os.Exit(1)`) on invalid config, including missing `DATABASE_URL`, `NATS_URL`, JWT verifier config, or `STORAGE_QUARANTINE_BUCKET == STORAGE_CLEAN_BUCKET`. Does NOT require `SUPABASE_AUTH_HOOK_SECRET`, `CLAMAV_ADDR`, or `SMTP_*`.
  2. Constructs `slog.Logger` via `middleware.NewLogger` and sets `slog.SetDefault(logger)`.
  3. Logs `cfg.Redacted()` at `slog.LevelDebug` (never prints DB DSN passwords, storage keys, JWT secrets, or Redis passwords).
  4. Opens a bounded `15 * time.Second` startup context (`startupCtx`):
     - Connects `db.NewPool(startupCtx, cfg.Database)` and verifies connectivity (`Ping`).
     - Initializes `newRedisClient(startupCtx, cfg.Redis)` (configures `TLSConfig` with `MinVersion: tls.VersionTLS12` when `REDIS_TLS=true`, pings Redis; returns `nil, nil` only when `REDIS_ADDR == ""` in `local` tests so `Limiter` falls back cleanly).
     - Initializes `middleware.NewVerifier(startupCtx, cfg.Auth, pool, rdb, logger)` (preloads JWKS when `SUPABASE_JWKS_URL` is configured).
     - Initializes `storage.NewClient(startupCtx, cfg.Storage)`.
     - Initializes `events.NewClient(startupCtx, cfg.NATS, logger)` and calls `natsClient.EnsureStream(startupCtx)` (`NUSTVERSE_EVENTS`, `nustverse.>`).
  5. Constructs `middleware.NewLimiter`, `healthChecker := handler.NewHealthChecker(...)`, repositories, services, handlers, and `router.New(router.Dependencies{..., Audit: nil})`.
  6. Configures `http.Server` with `Addr: net.JoinHostPort(cfg.Server.Host, cfg.Server.Port)`, `ReadHeaderTimeout: 5 * time.Second`, `ReadTimeout: cfg.Server.ReadTimeout` (`15s`), `WriteTimeout: cfg.Server.WriteTimeout` (`30s`), `IdleTimeout: 60 * time.Second`, and `MaxHeaderBytes: 1 << 20`.
  7. Creates `outboxRelay := events.NewOutboxRelay(pool, natsClient, cfg.NATS, logger)`.
- **Concurrent Runtime & Graceful Shutdown Lifecycle**:
  - Traps `SIGINT` and `SIGTERM` via `sigCtx, stop := signal.NotifyContext(ctx, syscall.SIGINT, syscall.SIGTERM)`.
  - Creates independent `relayCtx, cancelRelay := context.WithCancel(context.WithoutCancel(ctx))` and runs `http.Server` + `OutboxRelay` under an `errgroup`:
    1. Goroutine 1 runs `srv.ListenAndServe()` (treating `http.ErrServerClosed` as `nil`).
    2. Goroutine 2 runs `outboxRelay.Run(relayCtx)` (claims `public.event_outbox` rows via `FOR UPDATE SKIP LOCKED`, safely co-running alongside `resource` and `worker-file-check`).
    3. Shutdown watcher waits on `<-sigCtx.Done()` (or unexpected goroutine failure):
       - Calls `healthChecker.SetDraining(true)` so `GET /readyz` immediately returns `503 {"status":"draining",...}`.
       - Calls `srv.Shutdown(shutdownCtx)` bounded by `cfg.Server.ShutdownTimeout` (default `15 * time.Second`) so active search, notification, and moderation requests drain.
       - Calls `cancelRelay()` only **after** `srv.Shutdown` completes so final `event_outbox` rows from draining moderation reviews flush to NATS before exit.
  - Cleanup `defer` closes `verifier.Close()`, `natsClient.Close()`, `rdb.Close()` (if non-nil), and `pool.Close()`.

## DB Tables & Columns Touched
- None directly in `cmd/server/main.go`; passes `*db.Pool` to:
  - `middleware.Verifier`: reads `auth.users` (`id`, `email`, `email_confirmed_at`), `public.profiles` (`id`, `programme_id`, `admission_year`, `suspended_at`), `public.user_roles` (`user_id`, `role_code`).
  - `events.OutboxRelay`: reads/updates `public.event_outbox` (`id`, `topic`, `entity_id`, `payload`, `created_at`, `delivered_at`).
  - `ModerationRepo`, `SearchRepo`, `NotificationRepo`: read/write `public.moderation_queue` (view), `public.resources`, `public.resource_revisions`, `public.resource_files`, `public.resource_tags`, `public.tags`, `public.resource_duplicate_flags`, `public.resource_reports`, `public.audit_log`, `public.resource_search_documents`, `public.search_no_results`, `public.notifications`, `public.notification_preferences`, `public.course_follows`, `public.moderator_scopes`, `public.programme_courses`, `public.course_offerings`, `public.courses`, `public.schools`, `public.course_aliases`, `public.terms`, `public.instructors`, `public.resource_types`, `public.profile_directory`, `public.helpful_votes`, `public.bookmarks`, `public.resource_downloads`, `public.platform_settings`, and execute `app_private.review_resource(uuid, uuid, text, text)`, `app_private.can_moderate_course(uuid, uuid)`, `app_private.search_resources(...)`, `app_private.search_suggestions(text, uuid)`, and `app_private.is_active_student(uuid)`.

## Error Handling
- Startup configuration errors, invalid `SEARCH_LOG_NO_RESULTS` boolean syntax, or PostgreSQL, Redis, Storage, JWKS/Auth, or NATS stream initialization failures return wrapped errors to `main()`, which logs one structured `slog.Error` record (never printing DSNs, storage keys, or secrets per `SEC8`) and calls `os.Exit(1)`.
- Unexpected HTTP server failures (excluding `http.ErrServerClosed`) cancel `errgroup` shutdown and drain `OutboxRelay` cleanly after `srv.Shutdown`.
- `OutboxRelay` absorbs transient NATS errors internally with bounded exponential backoff (`500ms` -> `10s`) without taking down HTTP search or moderation endpoints (`REL1`, `REL3`).

## Config / Env Vars
- Consumes `config.Config` (`services/pkg/config/config.go`, `infra/.env.example`):
  - **Server**: `APP_ENV`, `HOST` (default `0.0.0.0`), `PORT` (default `8083`, fallback `MS_PORT`), `LOG_LEVEL` (`info`), `CORS_ALLOWED_ORIGINS`, `TRUST_PROXY` (`true`), `READ_TIMEOUT` (`15s`), `WRITE_TIMEOUT` (`30s`), `SHUTDOWN_TIMEOUT` (`15s`)
  - **Database**: `DATABASE_URL`, `DB_MAX_CONNS` (`20`), `DB_MIN_CONNS` (`2`), `DB_STATEMENT_TIMEOUT` (`5s`), `DB_REQUIRE_TLS`
  - **Auth (`SEC3`)**: `SUPABASE_URL`, `SUPABASE_JWKS_URL`, `SUPABASE_JWT_ISSUER`, `SUPABASE_JWT_AUDIENCE`, `SUPABASE_JWT_SECRET` (local HS256 fallback), `JWKS_CACHE_TTL` (`15m`), `STATUS_CACHE_TTL` (`15s`)
  - **Redis (`SEC4`)**: `REDIS_ADDR`, `REDIS_PASSWORD`, `REDIS_DB` (`0`), `REDIS_TLS`, `REDIS_KEY_PREFIX` (`nustverse`), `RATE_LIMIT_RPM` (`60` for search)
  - **NATS / Outbox (`REL3`)**: `NATS_URL`, `NATS_STREAM_NAME` (`NUSTVERSE_EVENTS`), `NATS_SUBJECT_PREFIX` (`nustverse`), `NATS_CONNECT_TIMEOUT` (`5s`), `OUTBOX_POLL_INTERVAL` (`500ms`), `OUTBOX_BATCH_SIZE` (`50`)
  - **Storage (`ADM3` cleanup)**: `STORAGE_PROVIDER`, `STORAGE_ENDPOINT`, `STORAGE_PUBLIC_ENDPOINT`, `STORAGE_REGION`, `STORAGE_USE_SSL`, `STORAGE_ACCESS_KEY`, `STORAGE_SECRET_KEY`, `STORAGE_QUARANTINE_BUCKET`, `STORAGE_CLEAN_BUCKET`
- Service-specific env var parsed by `parseSearchLogNoResults()`:
  - `SEARCH_LOG_NO_RESULTS` (default `true`; aligns with `SRCH9` / `ADM5` optional no-result query logging).

## Test Notes
- Smoke & lifecycle tests (`main_test.go`):
  - `run(ctx)` fails fast when `DATABASE_URL`, `NATS_URL`, `STORAGE_*` buckets are invalid/missing, or `SEARCH_LOG_NO_RESULTS` is non-boolean, and succeeds without `SUPABASE_AUTH_HOOK_SECRET`, `CLAMAV_ADDR`, or `SMTP_*`.
  - `newRedisClient` enforces `TLSConfig` (`MinVersion: tls.VersionTLS12`) when `REDIS_TLS=true` and fails fast on unreachable `REDIS_ADDR`.
  - Cancelling `ctx` immediately flips `/readyz` to `503 {"status":"draining"}`, stops accepting new HTTP connections, drains active HTTP requests via `srv.Shutdown`, lets `OutboxRelay` flush pending `event_outbox` rows until `srv.Shutdown` finishes, then closes NATS, Redis, Verifier, and DB pools with zero goroutine leaks.
