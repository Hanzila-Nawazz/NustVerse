# `services/identity-catalogue/internal/config/config.go`

## Purpose
Loads, validates, defaults, and redacts runtime configuration for the `identity-catalogue` HTTP microservice (`AUTH1-5`, `PROF1-6`, `CAT1-6`, `ADM1-5`, `REL1`, `SEC3`, `SEC4`, `SEC8`). Extends shared platform configuration (`services/pkg/config/config.go`) with `identity-catalogue` listener, Supabase auth-hook secret, and Redis validation rules, resolving every contradiction from the earlier thin stub.

**Architectural & Contradiction Reconciliation**:
- **Canonical configuration module (`services/pkg/config/config.go`)**: In the canonical `services/identity-catalogue/cmd/server/main.go` and `blueprint/CHECKLIST.md`, services load shared configuration directly via `config.Load("identity-catalogue")` in `services/pkg/config/config.go` rather than maintaining separate `internal/config` packages. This document defines the complete `identity-catalogue` `Config` contract if `services/identity-catalogue/internal/config/config.go` is retained as a service-scoped wrapper during consolidation.
- **Fixes 6 contradictions from the earlier thin stub**:
  1. **Requires `SUPABASE_AUTH_HOOK_SECRET` (`AUTH1`, `auth_hook.go`, `cmd/server/main.go`)**: The earlier stub claimed *"No additional env vars required beyond Base"*. Per `services/identity-catalogue/cmd/server/main.go` and `internal/handler/auth_hook.go`, `identity-catalogue` owns `POST /internal/auth/hooks/before-user-created` and MUST fail fast at startup if `SUPABASE_AUTH_HOOK_SECRET` is unset or empty.
  2. **Requires Redis (`SEC4`, `cmd/server/main.go`, `profile_service.go`, `admin_service.go`)**: `identity-catalogue` requires `REDIS_ADDR` (with `REDIS_PASSWORD`, `REDIS_DB`, `REDIS_TLS`, `REDIS_KEY_PREFIX`, `RATE_LIMIT_RPM`) for `middleware.NewVerifier` actor status cache invalidation (`InvalidateActorCache` on profile/role/suspension writes) and IP rate limiting (`middleware.NewLimiter`).
  3. **No NATS, Object Storage, ClamAV, or SMTP dependencies (`cmd/server/main.go`)**: Unlike the stale `pkg_config.Base` draft (which embedded `NATSUrl` and `MinIO*`), `identity-catalogue` does NOT connect to NATS JetStream, MinIO/Azure Blob, ClamAV, or SMTP. Startup validation MUST NOT require `NATS_URL`, `MINIO_*`, `STORAGE_*`, `CLAMAV_*`, or `SMTP_*`.
  4. **Full Supabase JWT + JWKS config (`SEC3`, `pkg/middleware/auth.go`)**: Supports `SUPABASE_URL`, `SUPABASE_JWKS_URL`, `SUPABASE_JWT_ISSUER`, `SUPABASE_JWT_AUDIENCE`, `SUPABASE_JWT_SECRET` (local/HS256 fallback), `JWKS_CACHE_TTL`, and `STATUS_CACHE_TTL` rather than only a bare `JWTSecret`.
  5. **Local vs Hosted TLS (`DATABASE_PROGRESS.md`, `local-development.md`)**: Enforces `DB_REQUIRE_TLS=true` (`sslmode=require`) and `REDIS_TLS=true` in `staging`/`production`, while `APP_ENV=local` allows local Supabase PostgreSQL (`127.0.0.1:54322`) and local Redis (`redis:6379`) without TLS.
  6. **Canonical port precedence, multi-error aggregation & redaction (`SEC8`, `AGENTS.md`)**: Reads `PORT` first with fallback to legacy `IC_PORT` (default `"8081"`), validates HTTP server timeouts (`READ_TIMEOUT=15s`, `WRITE_TIMEOUT=30s`, `SHUTDOWN_TIMEOUT=15s`) and `CORS_ALLOWED_ORIGINS`, aggregates all validation errors with `errors.Join`, and exposes `Redacted()` masking DB passwords, JWT secret, hook secret, and Redis password.

## Imports
- `errors`
- `fmt`
- `net`
- `net/url`
- `os`
- `strconv`
- `strings`
- `time`
- `github.com/nustverse/nustverse/services/pkg/config`

## Exports
```go
package config

type ServerConfig struct {
	Host               string        // env: HOST, default "0.0.0.0"
	Port               string        // env: PORT (fallback IC_PORT), default "8081"
	CORSAllowedOrigins []string      // env: CORS_ALLOWED_ORIGINS (comma-separated)
	TrustProxy         bool          // env: TRUST_PROXY, default true (behind Kong)
	ReadTimeout        time.Duration // env: READ_TIMEOUT, default 15s
	WriteTimeout       time.Duration // env: WRITE_TIMEOUT, default 30s
	ShutdownTimeout    time.Duration // env: SHUTDOWN_TIMEOUT, default 15s
}

type Config struct {
	Base   pkgconfig.Config // AppEnv, LogLevel, Database, Auth (incl. AuthHookSecret), Redis (no NATS/Storage/SMTP)
	Server ServerConfig
}

func Load() (Config, error)
func (c Config) Validate() error
func (c Config) Addr() string
func (c Config) Redacted() map[string]any
```

Internal helpers:
```go
func firstNonEmptyEnv(keys ...string) string
func parsePortEnv(keys ...string) (string, error)
func parseBoolEnv(key string, fallback bool) (bool, error)
func parseDurationEnv(key string, fallback time.Duration) (time.Duration, error)
func splitCSVEnv(key string) []string
```

## Connections to Other Files
- Wraps/delegates shared sub-configs (`DatabaseConfig`, `AuthConfig`, `RedisConfig`) from `services/pkg/config/config.go` (`config.Load("identity-catalogue")` is the canonical unified loader).
- Consumed at process startup by `services/identity-catalogue/cmd/server/main.go` (and legacy `services/identity-catalogue/cmd/main.go`).
- Supplies:
  - `DatabaseConfig` -> `services/pkg/db/postgres.go` (`NewPool`)
  - `AuthConfig` (`JWKSURL`, `Issuer`, `Audience`, `JWTSecret`, `AuthHookSecret`, `JWKSCacheTTL`, `StatusCacheTTL`) -> `services/pkg/middleware/auth.go` (`NewVerifier`, `RequireAuthHookSecret`) and `services/identity-catalogue/internal/handler/auth_hook.go`
  - `RedisConfig` -> `github.com/redis/go-redis/v9` (`NewClient`), `services/pkg/middleware/auth.go`, `services/pkg/middleware/ratelimit.go` (`NewLimiter`), `services/identity-catalogue/internal/service/{profile,admin}_service.go`
  - `ServerConfig` -> `http.Server` in `cmd/server/main.go` and CORS/proxy/logging setup in `services/identity-catalogue/internal/router/router.go`.
- Env keys match `services/identity-catalogue/Dockerfile`, `infra/docker/service.Dockerfile` (`SERVICE=identity-catalogue`, `HEALTH_PORT=8081`), `infra/.env.example`, and `infra/docker-compose.yml`.

## Endpoints / Logic Owned
- **Multi-Error Configuration Loading & Validation (`Load`, `Validate`)**:
  - Accumulates every missing or malformed field via `errors.Join` so operators fix all configuration issues in one pass.
  - **Core**: `APP_ENV` in `{"local", "staging", "production"}` (default `"local"`); `LOG_LEVEL` in `{"debug", "info", "warn", "error"}` (default `"info"`).
  - **Server**:
    - `Port`: checks `PORT`, then `IC_PORT`, defaulting to `"8081"`; validates integer range `1..65535`.
    - `Addr()`: returns `net.JoinHostPort(c.Server.Host, c.Server.Port)` (e.g., `"0.0.0.0:8081"`).
    - `ReadTimeout >= 1s`, `WriteTimeout >= 1s`, `ShutdownTimeout >= 5s`.
  - **Database**: requires `DATABASE_URL` with `postgres://` or `postgresql://` scheme; enforces `DB_REQUIRE_TLS=true` (`sslmode=require`/`verify-full`) when `APP_ENV` is `"staging"` or `"production"`.
  - **Auth (`SEC3`, `AUTH1`)**:
    - Requires at least one JWT verification key source: `SUPABASE_JWKS_URL` (valid `https://` or local `http://` URL, or derived from `SUPABASE_URL`) OR non-empty `SUPABASE_JWT_SECRET` (local/HS256 compatibility).
    - Requires non-empty `SUPABASE_AUTH_HOOK_SECRET` (min 16 bytes recommended in `staging`/`production`, non-empty in `local`) to protect `POST /internal/auth/hooks/before-user-created`.
    - Validates `JWKS_CACHE_TTL >= 30s` (default `15m`) and `STATUS_CACHE_TTL >= 1s` (default `15s`).
  - **Redis (`SEC4`)**:
    - Requires valid `host:port` `REDIS_ADDR`, `REDIS_DB >= 0`, `RATE_LIMIT_RPM > 0` (default `120`), and enforces `REDIS_TLS=true` in `staging`/`production`.
- **Safe Secret Redaction (`Redacted`, `SEC8`, `AGENTS.md`)**:
  - Returns a `map[string]any` safe for `slog.Debug` at startup: masks password/userinfo in `DATABASE_URL` (`***`), masks `REDIS_PASSWORD`, `SUPABASE_JWT_SECRET`, and `SUPABASE_AUTH_HOOK_SECRET` (`"***"` when set, `""` when empty), and emits non-secret operational values (`app_env`, `host`, `port`, `db_require_tls`, `redis_addr`, `redis_tls`, `cors_allowed_origins`).

## DB Tables & Columns Touched
None directly; provides pool/auth/cache configuration used by `identity-catalogue` repositories and middleware against `public.*`, `auth.users`, and `app_private.*`.

## Error Handling
- Invalid integers (`PORT=abc`, `REDIS_DB=-1`), invalid durations (`READ_TIMEOUT=bad`), malformed URLs (`DATABASE_URL`, `SUPABASE_URL`), missing `SUPABASE_AUTH_HOOK_SECRET`, or missing TLS in `staging`/`production` return joined errors via `errors.Join` **without echoing secret values**.
- Startup caller (`cmd/server/main.go`) logs the error once and exits with code `1`.

## Config / Env Vars
- **Core & Server**:
  - `APP_ENV` (`local` | `staging` | `production`, default `local`)
  - `LOG_LEVEL` (`debug` | `info` | `warn` | `error`, default `info`)
  - `HOST` (default `0.0.0.0`), `PORT` (fallback `IC_PORT`, default `8081`)
  - `CORS_ALLOWED_ORIGINS` (e.g., `http://127.0.0.1:3000,http://localhost:3000`)
  - `TRUST_PROXY` (default `true`), `READ_TIMEOUT` (default `15s`), `WRITE_TIMEOUT` (default `30s`), `SHUTDOWN_TIMEOUT` (default `15s`)
- **Database**:
  - `DATABASE_URL`, `DB_MAX_CONNS` (default `20`), `DB_MIN_CONNS` (default `2`), `DB_STATEMENT_TIMEOUT` (default `10s`), `DB_REQUIRE_TLS` (`true` in `staging`/`production`)
- **Auth & Hook**:
  - `SUPABASE_URL`, `SUPABASE_JWKS_URL`, `SUPABASE_JWT_ISSUER`, `SUPABASE_JWT_AUDIENCE`, `SUPABASE_JWT_SECRET` (local/HS256), `SUPABASE_AUTH_HOOK_SECRET` (required), `JWKS_CACHE_TTL` (default `15m`), `STATUS_CACHE_TTL` (default `15s`)
- **Redis & Rate Limit**:
  - `REDIS_ADDR`, `REDIS_PASSWORD`, `REDIS_DB` (default `0`), `REDIS_TLS` (`true` in `staging`/`production`), `REDIS_KEY_PREFIX` (default `nustverse`), `RATE_LIMIT_RPM` (default `120`)

## Test Notes
- Unit tests (`config_test.go`):
  - Minimal local env (`DATABASE_URL`, `SUPABASE_JWT_SECRET`, `SUPABASE_AUTH_HOOK_SECRET`, `REDIS_ADDR`) succeeds with `Port == "8081"` and does NOT require `NATS_URL`, `STORAGE_*`, `MINIO_*`, or `SMTP_*`.
  - Reads `IC_PORT=9081` fallback when `PORT` is unset, and prefers `PORT` when both are set.
  - Fails when `SUPABASE_AUTH_HOOK_SECRET` is missing, when `PORT=99999`, or when `APP_ENV=production` lacks `DB_REQUIRE_TLS=true` / `REDIS_TLS=true`, returning all failures in a single joined error.
  - Verifies `Redacted()` never contains `DATABASE_URL` password, `SUPABASE_JWT_SECRET`, `SUPABASE_AUTH_HOOK_SECRET`, or `REDIS_PASSWORD`.
