# `services/identity-catalogue/cmd/main.go`

## Purpose
Legacy/alternative entrypoint for the `identity-catalogue` HTTP microservice (`AUTH1-5`, `PROF1-6`, `CAT1-6`, `ADM1-5`, `MOD1`, `REL1`, `SEC3`, `SEC4`, `SEC8`). Initializes configuration, structured `log/slog` JSON logging, PostgreSQL connection pooling, Redis rate-limiting/actor-cache client, Supabase JWT verifier, health readiness checker, repositories, domain services, HTTP handlers, and Chi router, then runs the HTTP server with readiness draining and graceful shutdown on `SIGINT`/`SIGTERM`.

**Architectural & Contradiction Reconciliation**:
- **Canonical entrypoint (`services/identity-catalogue/cmd/server/main.go`)**:
  - Per `blueprint/CHECKLIST.md`, `services/identity-catalogue/Dockerfile.md`, `infra/docker/service.Dockerfile`, `services/identity-catalogue/go.mod.md`, and `services/identity-catalogue/cmd/server/main.go.md`, the authoritative Docker/production build target is **`./cmd/server`** (`services/identity-catalogue/cmd/server/main.go`).
  - Retaining both `cmd/main.go` and `cmd/server/main.go` creates two `main` packages under `services/identity-catalogue/cmd/`. **Recommended resolution**: keep `services/identity-catalogue/cmd/server/main.go` as the sole binary entrypoint and remove `cmd/main.go` (or keep `cmd/main.go` strictly synchronized with `cmd/server/main.go` below during consolidation).
- **Fixes 6 contradictions from the earlier thin stub**:
  1. **Replaces `go.uber.org/zap` with `log/slog` (`services/pkg/middleware/logging.go`, `go.mod.md`)**: Uses `middleware.NewLogger("identity-catalogue", cfg.AppEnv, cfg.LogLevel)` and `slog.SetDefault(logger)` instead of `zap` / `zap.Fatal`.
  2. **Replaces `pkg/db.Connect` with `db.NewPool` (`services/pkg/db/postgres.go`)**: Connects with bounded `15s` startup context and closes cleanly via `pool.Close()`.
  3. **Adds Redis, Supabase JWT `Verifier`, IP `Limiter`, and `telemetry.Checker` (`/healthz`, `/readyz`)**: Earlier stub omitted Redis (`REDIS_ADDR`), `middleware.NewVerifier` (JWKS + Redis `auth:actor:{userID}` cache), `middleware.NewLimiter` (`RATE_LIMIT_RPM=120`), and `telemetry.NewChecker` (`postgres` + `redis` readiness probes and `SetDraining(true)` on shutdown).
  4. **Fixes repository/service/handler wiring (`cmd/server/main.go.md`, `auth_hook.go.md`)**: Replaces non-existent `"domain"` and `"support"` constructor chains with the canonical consolidated components: `ProfileRepo` / `CatalogueRepo` / `AdminRepo` -> `ProfileService` / `CatalogueService` / `AdminService` -> `AuthHookHandler` / `ProfileHandler` / `CatalogueHandler` / `AdminHandler` (note: `AuthHookHandler` owns `POST /internal/auth/hooks/before-user-created` for `AUTH1`).
  5. **Fixes `cfg.Port` & server listener configuration**: Binds `cfg.Server.Addr()` (`PORT` with `IC_PORT` fallback, default `8081`) and configures `ReadHeaderTimeout: 5 * time.Second` alongside `ReadTimeout` (`15s`), `WriteTimeout` (`30s`), `IdleTimeout` (`60s`), and `MaxHeaderBytes` (`1 << 20`).
  6. **Secret hygiene (`SEC8`, `AGENTS.md`)**: Logs `cfg.Redacted()` at `debug` level only; fatal startup errors never print raw `DATABASE_URL`, `REDIS_PASSWORD`, `SUPABASE_JWT_SECRET`, or `SUPABASE_AUTH_HOOK_SECRET`.

## Imports
- `context`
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

// version is injected at build time via -ldflags "-X main.version=..."
var version = "dev"

func main()
```

Internal helpers:
```go
func run(ctx context.Context) error
func newRedisClient(ctx context.Context, cfg config.RedisConfig) (*redis.Client, error)
```

## Connections to Other Files
- **Canonical twin**: `services/identity-catalogue/cmd/server/main.go`.
- Loads and validates configuration via `services/pkg/config/config.go` (`config.Load("identity-catalogue")`; compatible with `services/identity-catalogue/internal/config/config.go`).
- Initializes structured JSON logging via `services/pkg/middleware/logging.go` (`middleware.NewLogger`).
- Opens PostgreSQL 17.12 pool via `services/pkg/db/postgres.go` (`db.NewPool`).
- Initializes `middleware.NewVerifier` (`services/pkg/middleware/auth.go`) and `middleware.NewLimiter` (`services/pkg/middleware/ratelimit.go`).
- Registers `postgres` and `redis` dependency checks on `telemetry.NewChecker` (`services/pkg/telemetry/health.go`).
- Instantiates repositories (`services/identity-catalogue/internal/repository/{profile,catalogue,admin}_repo.go`), services (`services/identity-catalogue/internal/service/{profile,catalogue,admin}_service.go`), and handlers (`services/identity-catalogue/internal/handler/{auth_hook,profile,catalogue,admin}.go`).
- Mounts HTTP routes via `services/identity-catalogue/internal/router/router.go` (`router.New`).
- Built by `services/identity-catalogue/Dockerfile` / `infra/docker/service.Dockerfile` and orchestrated by `infra/docker-compose.yml` and `infra/k8s/keda-and-hpa.yml`.

## Endpoints / Logic Owned
*(Process entrypoint — owns no HTTP routes directly; mounts the full `identity-catalogue` surface via `router.New` on `0.0.0.0:8081`:)*
- **Public / Infra Probes (no JWT)**:
  - `GET /healthz`, `GET /readyz`
  - `GET /api/v1/auth/allowed-domains` (`AUTH1`)
  - `POST /internal/auth/hooks/before-user-created` (`RequireAuthHookSecret`, `AUTH1`)
- **Authenticated Profile & Support (`Authenticate`)**:
  - `GET /api/v1/me/profile`, `PUT /api/v1/me/profile`, `POST /api/v1/me/support-requests`, `GET /api/v1/me/support-requests` *(allows incomplete/suspended accounts for onboarding and appeals)*
  - `POST /api/v1/me/batch` *(active complete profile)*
  - `GET /api/v1/users/{id}` *(active complete profile, privacy-masked `profile_directory`)*
- **Academic Catalogue & Two-Stage Requests (`Authenticate` + `RequireCompleteProfile`)**:
  - `GET /api/v1/catalogue/{campuses,schools,programmes,courses,courses/{id},instructors,terms,resource-types,offerings,tags}`
  - `POST /api/v1/catalogue/requests`, `GET /api/v1/me/catalogue-requests`
  - `GET /api/v1/catalogue/requests/queue`, `POST /api/v1/catalogue/requests/{id}/review` (`moderator | administrator`)
- **Administrator Governance (`/api/v1/admin/*`, `RequireRole("administrator")`)**:
  - Catalogue CRUD + links + aliases + `POST /api/v1/admin/offerings/merge`, allowed domains CRUD, tags CRUD, users directory + roles + `moderator-scopes` + `suspend`/`unsuspend`, support queue/review, `GET /api/v1/admin/audit-logs`, `GET /api/v1/admin/stats`.
- **Startup & Shutdown Lifecycle (`run`)**:
  1. `config.Load("identity-catalogue")` -> fail fast on invalid config or missing `SUPABASE_AUTH_HOOK_SECRET`.
  2. `middleware.NewLogger` -> set default `slog.Logger` -> log `cfg.Redacted()` at `debug`.
  3. `startupCtx` (`15s`): `db.NewPool`, `newRedisClient` (TLS when `REDIS_TLS=true`), `middleware.NewVerifier`.
  4. Build `telemetry.NewChecker("identity-catalogue", version, logger, PingerCheck("postgres", 2s, pool), RedisPingCheck("redis", 2s, rdb))`.
  5. Wire repos -> services -> handlers -> `router.New(...)`.
  6. Start `http.Server` (`Addr: cfg.Server.Addr()`, `ReadTimeout: 15s`, `WriteTimeout: 30s`, `ReadHeaderTimeout: 5s`, `IdleTimeout: 60s`, `MaxHeaderBytes: 1 << 20`).
  7. Trap `SIGINT`/`SIGTERM` -> `healthChecker.SetDraining(true)` -> `srv.Shutdown` (`15s`) -> `verifier.Close()`, `rdb.Close()`, `pool.Close()`.

## DB Tables & Columns Touched
- None directly; injects `*db.Pool` into `middleware.Verifier`, `ProfileRepo`, `CatalogueRepo`, and `AdminRepo` touching `public.campuses`, `public.schools`, `public.programmes`, `public.courses`, `public.programme_courses`, `public.course_aliases`, `public.instructors`, `public.instructor_schools`, `public.terms`, `public.course_offerings`, `public.allowed_email_domains`, `public.resource_types`, `public.tags`, `public.profiles`, `public.profile_directory`, `public.roles`, `public.user_roles`, `public.moderator_scopes`, `public.support_requests`, `public.catalogue_requests`, `public.audit_log`, `public.search_no_results`, `public.resources`, `public.helpful_votes`, `auth.users`, and `app_private.*`.
- Note: `identity-catalogue` does **not** run `events.OutboxRelay` and has **no** dependency on NATS, MinIO/Azure Blob, ClamAV, or SMTP.

## Error Handling
- Invalid config, unreachable PostgreSQL/Redis, or initial JWKS fetch error returns a wrapped error to `main()`, which logs one structured `slog.Error` entry (free of secrets) and calls `os.Exit(1)`.
- Unexpected `srv.ListenAndServe()` failures (other than `http.ErrServerClosed`) trigger resource cleanup and exit `1`.
- Shutdown deadline exceedance logs `slog.Error` and still closes `verifier`, `rdb`, and `pool`.

## Config / Env Vars
- Server: `APP_ENV`, `HOST` (`0.0.0.0`), `PORT` (fallback `IC_PORT`, default `8081`), `LOG_LEVEL`, `CORS_ALLOWED_ORIGINS`, `TRUST_PROXY` (`true`), `READ_TIMEOUT` (`15s`), `WRITE_TIMEOUT` (`30s`), `SHUTDOWN_TIMEOUT` (`15s`)
- Database: `DATABASE_URL`, `DB_MAX_CONNS`, `DB_MIN_CONNS`, `DB_STATEMENT_TIMEOUT`, `DB_REQUIRE_TLS`
- Auth & Hook (`AUTH1`, `SEC3`): `SUPABASE_URL`, `SUPABASE_JWKS_URL`, `SUPABASE_JWT_ISSUER`, `SUPABASE_JWT_AUDIENCE`, `SUPABASE_JWT_SECRET` (local HS256 fallback), `SUPABASE_AUTH_HOOK_SECRET` (required), `JWKS_CACHE_TTL`, `STATUS_CACHE_TTL`
- Redis (`SEC4`): `REDIS_ADDR`, `REDIS_PASSWORD`, `REDIS_DB`, `REDIS_TLS`, `REDIS_KEY_PREFIX` (`nustverse`), `RATE_LIMIT_RPM` (`120`)

## Test Notes
- Smoke & lifecycle tests (`main_test.go`):
  - Fails fast (`exit 1`) when `DATABASE_URL`, `REDIS_ADDR`, or `SUPABASE_AUTH_HOOK_SECRET` is missing, and succeeds without `NATS_URL`, `STORAGE_*`, `CLAMAV_*`, or `SMTP_*`.
  - Cancelling `ctx` immediately flips `GET /readyz` to `503 {"status":"draining"}`, finishes active in-flight HTTP requests within `SHUTDOWN_TIMEOUT`, closes `verifier`, `rdb`, and `pool`, and leaks zero goroutines.
