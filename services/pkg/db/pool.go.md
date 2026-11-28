# `services/pkg/db/pool.go`

## Purpose
Legacy/split PostgreSQL pool initialization file in `services/pkg/db`, consolidated into `services/pkg/db/postgres.go` (`MNT1`, `PER1`, `SEC6`, `SEC8`, `AGENTS.md`, `docs/database/application-schema.md`). Manages `pgxpool.Pool` creation, PgBouncer/pooler query execution mode, statement timeouts, conditional TLS enforcement, health pings, and graceful shutdown across all Go microservices and workers.

**Architectural & Contradiction Reconciliation**:
- **Consolidation with `services/pkg/db/postgres.go` (`blueprint/CHECKLIST.md`, `services/pkg/go.mod.md`)**:
  - Both `pool.go` and `postgres.go` live in Go `package db`. In the canonical layout, `services/pkg/db/postgres.go` already defines `Pool`, `Querier`, `AppError`, `NewPool`, `Close`, `Ping`, `WithTx`, `WithReadTx`, `WithActorTx`, and `MapPGError`.
  - **Recommended resolution**: remove `services/pkg/db/pool.go` in favor of `postgres.go` alone, OR split cleanly without duplicate symbols (`pool.go` owns `Pool`, `Querier`, `NewPool`, `Close`, `Ping`, `Querier()`; `postgres.go` owns `WithTx`, `WithReadTx`, `WithActorTx`, `AppError`, `MapPGError`).
- **Fixes 5 contradictions from the earlier thin stub**:
  1. **Canonical constructor & wrapper (`NewPool(ctx, cfg config.DatabaseConfig) (*Pool, error)`, NOT `Connect(ctx, dsn) (*pgxpool.Pool, error)`)**: Every service `cmd/server/main.go` and worker `cmd/worker/main.go` invokes `db.NewPool(startupCtx, cfg.Database)` and `pool.Close()` / `pool.Ping(ctx)`.
  2. **Configurable TLS via `DB_REQUIRE_TLS` (NOT unconditional `sslmode=require`)**: Local Supabase PostgreSQL (`127.0.0.1:54322` per `docs/database/local-development.md` and `DATABASE_PROGRESS.md`) runs without TLS (`DB_REQUIRE_TLS=false`), whereas hosted Supabase Mumbai requires TLS (`DB_REQUIRE_TLS=true`, verifying `sslmode=require` or `verify-full`).
  3. **PgBouncer-safe `DefaultQueryExecMode` & `statement_timeout`**: Configures `pgx.QueryExecModeCacheDescribe` (compatible with Supabase session pooler), `MaxConns` (`20` API / `10` workers), `MinConns` (`2`), `MaxConnLifetime`, `MaxConnIdleTime`, `HealthCheckPeriod` (`30s`), and `ConnConfig.RuntimeParams["statement_timeout"]` (e.g., `5s` for search SLO `PER1`).
  4. **Least-privilege PostgreSQL connection role (`AGENTS.md`, `application-schema.md`, `DATABASE_PROGRESS.md`)**: All 42 `public` tables and `app_private.*` functions have RLS enabled and privileges revoked from `PUBLIC`, `anon`, `authenticated`, and `service_role`. Services connect via a dedicated least-privilege application role (e.g., `nustverse_backend` / worker roles granted `EXECUTE` on required `app_private.*` functions and scoped table permissions) — never `postgres` superuser in production, and never treating `service_role` bypass as user authorization.
  5. **Secret-safe error messages (`SEC8`, `AGENTS.md`)**: Startup errors from `pgxpool.ParseConfig` or `pool.Ping` never log or wrap raw `DATABASE_URL` passwords.

## Imports
- `context`
- `errors`
- `fmt`
- `strings`
- `time`
- `github.com/jackc/pgx/v5`
- `github.com/jackc/pgx/v5/pgconn`
- `github.com/jackc/pgx/v5/pgxpool`
- `github.com/nustverse/nustverse/services/pkg/config`

## Exports
*(Aligned with `services/pkg/db/postgres.go` — if both files coexist in `package db`, keep these declarations in exactly one file.)*

```go
package db

type Querier interface {
	Exec(ctx context.Context, sql string, arguments ...any) (pgconn.CommandTag, error)
	Query(ctx context.Context, sql string, args ...any) (pgx.Rows, error)
	QueryRow(ctx context.Context, sql string, args ...any) pgx.Row
}

type Pool struct {
	Raw *pgxpool.Pool
}

func NewPool(ctx context.Context, cfg config.DatabaseConfig) (*Pool, error)
func (p *Pool) Close()
func (p *Pool) Ping(ctx context.Context) error
func (p *Pool) Querier() Querier
```

## Connections to Other Files
- **Canonical companion / target of consolidation**: `services/pkg/db/postgres.go` (`WithTx`, `WithReadTx`, `WithActorTx`, `AppError`, `MapPGError`).
- **Configured via**: `config.DatabaseConfig` in `services/pkg/config/config.go` (`DATABASE_URL`, `DB_MAX_CONNS`, `DB_MIN_CONNS`, `DB_STATEMENT_TIMEOUT`, `DB_REQUIRE_TLS`).
- **Initialized and closed by**:
  - `services/identity-catalogue/cmd/server/main.go` (and `cmd/main.go`)
  - `services/resource/cmd/server/main.go`
  - `services/moderation-search/cmd/server/main.go` (and `cmd/main.go`)
  - `services/worker-file-check/cmd/worker/main.go` (and `services/file-check-worker/cmd/main.go`)
  - `services/worker-notification/cmd/worker/main.go` (and `services/notification-worker/cmd/main.go`)
- **Readiness probed by**: `services/pkg/telemetry/health.go` (`telemetry.PingerCheck("postgres", 2*time.Second, pool)` for `GET /readyz`).

## Endpoints / Logic Owned
*(Shared library package — exposes no HTTP routes directly.)*
- **`NewPool(ctx, cfg)`**:
  1. Validates `strings.TrimSpace(cfg.URL) != ""`.
  2. If `cfg.RequireTLS` is true, verifies the parsed DSN/TLS config enforces TLS (`sslmode=require`, `verify-ca`, or `verify-full`) and rejects insecure `sslmode=disable`/`prefer` before connecting.
  3. Parses DSN with `pgxpool.ParseConfig(cfg.URL)` (sanitizing any parse error so credentials are never echoed).
  4. Applies pool bounds: `MaxConns` (defaults `10` if `<= 0`, typically `20` for HTTP APIs / `5–10` for workers), `MinConns` (default `2`, clamped `<= MaxConns`), `MaxConnLifetime` (`30m`), `MaxConnIdleTime` (`5m`), `HealthCheckPeriod` (`30s`).
  5. Sets `poolCfg.ConnConfig.DefaultQueryExecMode = pgx.QueryExecModeCacheDescribe` for Supabase session-pooler compatibility (`PER1`).
  6. Injects `statement_timeout` (`strconv.FormatInt(cfg.StatementTimeout.Milliseconds(), 10)`) into `poolCfg.ConnConfig.RuntimeParams` when `cfg.StatementTimeout > 0` (e.g. `5000` ms).
  7. Creates pool via `pgxpool.NewWithConfig(ctx, poolCfg)` and runs `pool.Ping(ctx)` to fail fast on unreachable PostgreSQL; on ping failure, closes the pool before returning the wrapped error.
- **`Ping(ctx)`**:
  - Nil-safe wrapper calling `p.Raw.Ping(ctx)` (returns error if `p == nil || p.Raw == nil`), backing `/readyz` readiness probes.
- **`Close()`**:
  - Nil-safe wrapper calling `p.Raw.Close()` in every service/worker shutdown hook after HTTP/worker draining finishes.
- **`Querier()`**:
  - Exposes `p.Raw` as `Querier` interface for read-only/testable query callers.

## DB Tables & Columns Touched
- None directly; establishes the pooled PostgreSQL 17.12 connection used across all 42 `public.*` tables/views, `auth.users` (read-only joins where explicitly scoped), and `app_private.*` functions defined in `supabase/migrations/20261125000100`–`20261125001200`.

## Error Handling
- Startup validation (`RequireTLS` violated, missing `DATABASE_URL`, malformed DSN) or failed initial `Ping` returns a descriptive wrapped error **redacting** username/password/query-secret parameters (`SEC8`), causing `main()` to log and exit `1`.
- Runtime query timeouts (`statement_timeout` SQLSTATE `57014`) and connection saturation errors propagate to `db.MapPGError` and `httputil.WriteAppError` (`500`/`503`) without exposing DSNs or SQL internals (`SEC6`).

## Config / Env Vars
- `DATABASE_URL` (required; local `postgresql://...@127.0.0.1:54322/postgres`, production Supabase Mumbai session-pooler DSN)
- `DB_MAX_CONNS` (integer, e.g. `20` API services / `5`–`10` workers)
- `DB_MIN_CONNS` (integer, default `2`)
- `DB_STATEMENT_TIMEOUT` (duration, e.g. `5s` for API services / `30s` for workers)
- `DB_REQUIRE_TLS` (boolean, `false` for local Supabase, `true` for hosted Supabase Mumbai)

## Test Notes
- Unit tests (`pool_test.go`):
  - `NewPool` rejects empty `DATABASE_URL` and rejects `sslmode=disable` when `RequireTLS == true` without panicking or leaking password strings from `postgresql://user:supersecret@db.example.com:5432/postgres?sslmode=disable`.
  - `Ping(ctx)` and `Close()` handle `nil` `*Pool` safely without panicking.
- Integration test against local Supabase / disposable PostgreSQL 17.12:
  - `NewPool` connects as least-privilege backend role, enforces `statement_timeout` (`SELECT pg_sleep(2)` fails with `57014` when `StatementTimeout = 100ms`), and `Ping` succeeds before `Close` and fails cleanly after `Close`.
