# `services/identity-catalogue/cmd/server/main.go`

## Purpose
Canonical application entrypoint for the `identity-catalogue` HTTP microservice (`AUTH1-5`, `PROF1-6`, `CAT1-6`, `ADM1-5`, `MOD1`, `REL1`, `SEC3`, `SEC4`, `SEC8`, `MNT1`). Wires environment configuration, structured JSON logging (`log/slog`), PostgreSQL 17.12 connection pooling, Redis rate-limiting/actor-cache client, Supabase JWT verifier, readiness health checker, repositories (`ProfileRepo`, `CatalogueRepo`, `AdminRepo`), domain services, HTTP handlers (`AuthHookHandler`, `ProfileHandler`, `CatalogueHandler`, `AdminHandler`), and Chi router, then serves HTTP traffic with Kubernetes-compatible readiness draining and graceful shutdown.

**Architectural & Contradiction Reconciliation**:
- **Canonical entrypoint vs legacy `cmd/main.go`**: Built as `./cmd/server` by `infra/docker/service.Dockerfile` (`SERVICE=identity-catalogue`, `HEALTH_PORT=8081`) and `infra/docker-compose.yml` (`blueprint/CHECKLIST.md`). Supersedes the legacy `services/identity-catalogue/cmd/main.go` draft.
- **Reconciles `NewLimiter`, `ProfileService`/`AdminService`, and `router.Dependencies` wiring**: Passes `middleware.WithTrustProxy(cfg.Server.TrustProxy)` to `middleware.NewLimiter`, injects `*redis.Client` into `NewProfileService` and `NewAdminService` (for `InvalidateActorCache`) while `NewCatalogueService` takes `(catalogueRepo, logger)`, binds `cfg.Server.Addr()` (`PORT` with `IC_PORT` fallback, default `8081`), and validates `cfg.Auth.AuthHookSecret != ""` at startup because `identity-catalogue` owns `POST /internal/auth/hooks/before-user-created` (`AUTH1`).

## Imports
- `context`
- `crypto/tls`
- `errors`
- `fmt`
- `log/slog`
- `net/http`
- `os`
- `os/signal`
- `syscall`
- `time`
- `github.com/redis/go-redis/v9`
- `github.com/nustverse/nustverse/services/identity-catalogue/internal/handler`
- `github.com/nustverse/nustverse/services/identity-catalogue/internal/repository`
- `github.com/nustverse/nustverse/services/identity-catalogue/internal/router`
- `github.com/nustverse/nustverse/services/identity-catalogue/internal/service`
- `github.com/nustverse/nustverse/services/pkg/config`
- `github.com/nustverse/nustverse/services/pkg/db`
- `github.com/nustverse/nustverse/services/pkg/middleware`
- `github.com/nustverse/nustverse/services/pkg/telemetry`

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
```

## Connections to Other Files
- Loads and validates `config.Config` via `services/pkg/config/config.go` (`config.Load("identity-catalogue")`, compatible with `services/identity-catalogue/internal/config/config.go`).
- Initializes structured JSON logging via `middleware.NewLogger("identity-catalogue", cfg.Server.Env, cfg.Server.LogLevel)` in `services/pkg/middleware/logging.go`.
- Connects to PostgreSQL 17.12 via `db.NewPool(startupCtx, cfg.Database)` in `services/pkg/db/postgres.go`.
- Initializes `middleware.NewVerifier(startupCtx, cfg.Auth, pool, rdb, logger)` (`services/pkg/middleware/auth.go`) and `middleware.NewLimiter(rdb, cfg.Redis, logger, middleware.WithTrustProxy(cfg.Server.TrustProxy))` (`services/pkg/middleware/ratelimit.go`).
- Registers `"postgres"` (`telemetry.PingerCheck`) and `"redis"` (`telemetry.RedisPingCheck`) probes in `telemetry.NewChecker("identity-catalogue", version, logger, ...)` (`services/pkg/telemetry/health.go`; aligns with `services/identity-catalogue/internal/handler/health.go`).
- Instantiates and wires:
  - Repositories: `repository.NewProfileRepo(pool)` (`profile_repo.go`), `repository.NewCatalogueRepo(pool)` (`catalogue_repo.go`), `repository.NewAdminRepo(pool)` (`admin_repo.go`).
  - Services: `service.NewProfileService(profileRepo, rdb, logger)` (`profile_service.go`), `service.NewCatalogueService(catalogueRepo, logger)` (`catalogue_service.go`), `service.NewAdminService(adminRepo, rdb, logger)` (`admin_service.go`).
  - Handlers: `handler.NewAuthHookHandler(catalogueSvc, logger)` (`auth_hook.go`), `handler.NewProfileHandler(profileSvc)` (`profile.go`), `handler.NewCatalogueHandler(catalogueSvc)` (`catalogue.go`), `handler.NewAdminHandler(adminSvc)` (`admin.go`).
- Builds the Chi `http.Handler` via `router.New(router.Dependencies{...})` in `services/identity-catalogue/internal/router/router.go` (`Support` left `nil` because `ProfileHandler` and `AdminHandler` own support routes).
- Built as a static `CGO_ENABLED=0` binary by `infra/docker/service.Dockerfile` (`SERVICE=identity-catalogue`, `HEALTH_PORT=8081`) and orchestrated by `infra/docker-compose.yml` (`:8081`) and `infra/k8s/keda-and-hpa.yml` (HPA + PDB).

## Endpoints / Logic Owned
*(Process entrypoint — registers all routes via `services/identity-catalogue/internal/router/router.go` and listens on `cfg.Server.Addr()`, default `0.0.0.0:8081`:)*
- **Mounted Surface Summary**:
  - **Probes & Auth Hook (no user JWT)**: `GET /healthz`, `GET /readyz`, `GET /api/v1/auth/allowed-domains`, `POST /internal/auth/hooks/before-user-created` (`RequireAuthHookSecret`).
  - **Authenticated Onboarding & Support Appeals (`Authenticate`)**: `GET/PUT /api/v1/me/profile`, `POST/GET /api/v1/me/support-requests`.
  - **Active Complete-Profile & Catalogue (`Authenticate + RequireCompleteProfile`)**: `POST /api/v1/me/batch`, `GET /api/v1/users/{id}`, `GET /api/v1/catalogue/{campuses,schools,programmes,courses,courses/{id},instructors,terms,resource-types,offerings,tags}`, `POST /api/v1/catalogue/requests`, `GET /api/v1/me/catalogue-requests`, plus moderator/admin `GET /api/v1/catalogue/requests/queue` and `POST /api/v1/catalogue/requests/{id}/review`.
  - **Administrator Governance (`RequireRole("administrator")`)**: `/api/v1/admin/*` catalogue CRUD, offering merges, domains, tags, users/roles/moderator-scopes/suspensions, support reviews, audit logs, and platform stats.
- **Startup Sequence (`run`)**:
  1. Loads configuration (`config.Load("identity-catalogue")`) and verifies `cfg.Auth.AuthHookSecret != ""` and `cfg.Redis.Addr != ""`; returns an error on invalid config.
  2. Constructs `slog.Logger` via `middleware.NewLogger` and sets `slog.SetDefault(logger)`.
  3. Logs `cfg.Redacted()` at `slog.LevelDebug` (never prints raw DSN passwords, `SUPABASE_JWT_SECRET`, `SUPABASE_AUTH_HOOK_SECRET`, or `REDIS_PASSWORD`).
  4. Opens a bounded `15 * time.Second` startup context (`startupCtx`) to initialize `db.NewPool`, `newRedisClient` (enabling `TLSConfig` with `MinVersion: tls.VersionTLS12` when `cfg.Redis.UseTLS` is true and running `rdb.Ping(startupCtx)`), and `middleware.NewVerifier` (fetches initial JWKS keys when `SUPABASE_JWKS_URL` is configured).
  5. Constructs `middleware.NewLimiter`, `telemetry.NewChecker` (`postgres` + `redis`, `2s` check timeout each), repositories, services, handlers, and `router.New`.
  6. Starts `http.Server` with `Addr: cfg.Server.Addr()`, `ReadTimeout: cfg.Server.ReadTimeout` (`15s`), `WriteTimeout: cfg.Server.WriteTimeout` (`30s`), `ReadHeaderTimeout: 5 * time.Second`, `IdleTimeout: 60 * time.Second`, and `MaxHeaderBytes: 1 << 20`.
- **Graceful Shutdown Lifecycle**:
  - `signal.NotifyContext(ctx, syscall.SIGINT, syscall.SIGTERM)` traps termination signals.
  - On signal receipt (or `ctx.Done()`):
    1. Calls `healthChecker.SetDraining(true)` so `GET /readyz` immediately returns `503 {"status":"draining",...}` to Kubernetes/Kong while in-flight requests drain.
    2. Calls `srv.Shutdown(shutdownCtx)` bounded by `cfg.Server.ShutdownTimeout` (default `15 * time.Second`).
    3. Releases `verifier.Close()`, `rdb.Close()`, and `pool.Close()` in reverse initialization order via `defer`.

## DB Tables & Columns Touched
- None directly in `main.go`; passes `*db.Pool` to `middleware.Verifier` and repositories (`ProfileRepo`, `CatalogueRepo`, `AdminRepo`), which read/write:
  - `auth.users` (`id`, `email`, `email_confirmed_at`)
  - `public.campuses`, `public.schools`, `public.programmes`, `public.courses`, `public.programme_courses`, `public.course_aliases`, `public.instructors`, `public.instructor_schools`, `public.terms`, `public.course_offerings`, `public.allowed_email_domains`, `public.resource_types`, `public.tags`
  - `public.profiles`, `public.profile_directory`, `public.roles`, `public.user_roles`, `public.moderator_scopes`, `public.support_requests`, `public.catalogue_requests`, `public.audit_log`, `public.platform_settings`
  - Read/update side-effects: `public.resources` (offering merges & public counts), `public.helpful_votes` (public counts), `public.search_no_results` (admin stats)
  - SQL helpers: `app_private.is_allowed_registration_email(text)`, `app_private.change_own_batch(uuid, smallint)`, `app_private.review_support_request(uuid, uuid, boolean, text)`, `app_private.request_contribution_option(uuid, uuid, text, text, text)`, `app_private.review_catalogue_request(uuid, uuid, text, text, uuid)`.
- Note: `identity-catalogue` does **not** own `file_check_jobs` or run `events.OutboxRelay` and has **no** dependency on NATS, MinIO/Azure Blob, ClamAV, or SMTP.

## Error Handling
- Startup validation errors, missing `SUPABASE_AUTH_HOOK_SECRET`, `db.NewPool` connection failures, Redis `Ping` failures, or initial JWKS bootstrap errors return wrapped errors to `main()`, which logs a single structured `slog.Error` record (free of credentials) and calls `os.Exit(1)`.
- Unexpected `srv.ListenAndServe()` failures (excluding `http.ErrServerClosed`) trigger resource cleanup and return a non-zero exit status.
- If `srv.Shutdown(shutdownCtx)` exceeds `ShutdownTimeout`, `run` logs `slog.Error`, closes `verifier`, `rdb`, and `pool` cleanly, and returns the shutdown error.

## Config / Env Vars
- Consumes `config.Config` (`services/pkg/config/config.go`, `infra/.env.example`):
  - **Server**: `APP_ENV`, `HOST` (default `0.0.0.0`), `PORT` (or `IC_PORT` fallback, default `8081`), `LOG_LEVEL` (`info`), `CORS_ALLOWED_ORIGINS`, `TRUST_PROXY` (`true`), `READ_TIMEOUT` (`15s`), `WRITE_TIMEOUT` (`30s`), `SHUTDOWN_TIMEOUT` (`15s`)
  - **Database**: `DATABASE_URL`, `DB_MAX_CONNS` (`20`), `DB_MIN_CONNS` (`2`), `DB_STATEMENT_TIMEOUT` (`5s`), `DB_REQUIRE_TLS`
  - **Auth & Hook (`AUTH1`, `SEC3`)**: `SUPABASE_URL`, `SUPABASE_JWKS_URL`, `SUPABASE_JWT_ISSUER`, `SUPABASE_JWT_AUDIENCE`, `SUPABASE_JWT_SECRET` (local HS256 fallback), `SUPABASE_AUTH_HOOK_SECRET` (required), `JWKS_CACHE_TTL` (`15m`), `STATUS_CACHE_TTL` (`15s`)
  - **Redis (`SEC4`)**: `REDIS_ADDR`, `REDIS_PASSWORD`, `REDIS_DB`, `REDIS_TLS`, `REDIS_KEY_PREFIX` (`nustverse`), `RATE_LIMIT_RPM` (`120`).

## Test Notes
- Smoke & lifecycle tests (`main_test.go`):
  - Verify `run(ctx)` fails fast when `DATABASE_URL`, `REDIS_ADDR`, or `SUPABASE_AUTH_HOOK_SECRET` is missing, and starts cleanly without `NATS_URL`, `STORAGE_*`, `CLAMAV_ADDR`, or `SMTP_*`.
  - Verify `newRedisClient` enforces TLS (`MinVersion: tls.VersionTLS12`) when `UseTLS` is true and fails fast on unreachable `REDIS_ADDR`.
  - Verify cancelling `ctx` immediately flips `GET /readyz` to `503 {"status":"draining"}`, finishes active in-flight HTTP requests within `ShutdownTimeout`, and closes `verifier`, `rdb`, and `pool` with zero goroutine leaks.
