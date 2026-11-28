# `services/moderation-search/internal/handler/health.go`

## Purpose
Exposes service-specific HTTP liveness (`/healthz`) and readiness (`/readyz`) probe handlers and dependency check wiring for the `moderation-search` microservice (`REL1`, `MNT1`, `SEC8`). Wraps the shared `services/pkg/telemetry` `Checker` with `moderation-search`'s actual runtime dependencies—PostgreSQL, Redis, and NATS JetStream—fixing the earlier stub omission that checked only the database pool while omitting Redis and the `OutboxRelay` NATS dependency.

## Imports
- `net/http`
- `time`
- `log/slog`
- `github.com/go-chi/chi/v5`
- `github.com/redis/go-redis/v9`
- `github.com/nustverse/nustverse/services/pkg/db`
- `github.com/nustverse/nustverse/services/pkg/events`
- `github.com/nustverse/nustverse/services/pkg/telemetry`

## Exported Structs, Interfaces & Functions
```go
package handler

const DefaultHealthCheckTimeout = 2 * time.Second

type HealthHandler struct {
	checker *telemetry.Checker
}

func NewHealthChecker(
	version string,
	pool *db.Pool,
	rdb *redis.Client,
	natsClient *events.Client,
	logger *slog.Logger,
) *telemetry.Checker

func NewHealthHandler(checker *telemetry.Checker) *HealthHandler
func (h *HealthHandler) Mount(r chi.Router)
func (h *HealthHandler) Live(w http.ResponseWriter, r *http.Request)
func (h *HealthHandler) Ready(w http.ResponseWriter, r *http.Request)
```

## Connections to Other Files
- Delegates core probe orchestration, panic recovery, draining state, and sanitized JSON output to `services/pkg/telemetry/health.go` (`telemetry.Checker`, `PingerCheck`, `RedisPingCheck`).
- Constructed in `services/moderation-search/cmd/server/main.go` with `version`, `*db.Pool` (`services/pkg/db/postgres.go`), `*redis.Client`, `*events.Client` (`services/pkg/events/nats.go`), and `*slog.Logger`.
- Mounted at root in `services/moderation-search/internal/router/router.go` **outside** the `Authenticate`, `RequireCompleteProfile`, and `DefaultIPPolicy` rate-limit middleware groups so Kubernetes, Docker, and Kong active health checks never receive `401` or `429`.
- Probe paths match `infra/docker/service.Dockerfile`, `services/moderation-search/Dockerfile`, `infra/docker-compose.yml`, and `infra/k8s/keda-and-hpa.yml` (replaces the earlier draft `/health/live` and `/health/ready` paths; router may optionally register `/health/live` and `/health/ready` as compatibility aliases pointing to `Live` and `Ready` while `/healthz` and `/readyz` remain canonical).

## Endpoints / Logic Owned
- **`NewHealthChecker`**:
  - Builds `*telemetry.Checker` for service `"moderation-search"` with three `2s`-bounded `DependencyCheck` entries:
    1. `"postgres"`: `telemetry.PingerCheck("postgres", DefaultHealthCheckTimeout, pool)` (`pool.Ping(ctx)`).
    2. `"redis"`: `telemetry.RedisPingCheck("redis", DefaultHealthCheckTimeout, rdb)` (`rdb.Ping(ctx).Err()`).
    3. `"nats"`: `telemetry.PingerCheck("nats", DefaultHealthCheckTimeout, natsClient)` (if `natsClient != nil`, checks NATS connection and `NUSTVERSE_EVENTS` JetStream stream availability).
- **`GET /healthz` (`Live`)**:
  - Unauthenticated liveness probe (`telemetry.Checker.LivenessHandler()`).
  - Never queries PostgreSQL, Redis, or NATS so transient downstream restarts do not trigger CrashLoopBackOff pod restarts.
  - Always returns `200 OK` (`Content-Type: application/json; charset=utf-8`, `X-Content-Type-Options: nosniff`) while the HTTP server is accepting requests:
    ```json
    {
      "status": "ok",
      "service": "moderation-search",
      "version": "1.0.0",
      "timestamp": "2026-11-28T05:00:00Z"
    }
    ```
- **`GET /readyz` (`Ready`)**:
  - Unauthenticated readiness probe (`telemetry.Checker.ReadinessHandler()`).
  - Returns `503 Service Unavailable` immediately when `checker.IsDraining()` is `true` (set on `SIGINT`/`SIGTERM` before `srv.Shutdown` in `services/moderation-search/cmd/server/main.go`):
    ```json
    {
      "status": "draining",
      "service": "moderation-search",
      "version": "1.0.0",
      "timestamp": "2026-11-28T05:00:00Z"
    }
    ```
  - Otherwise runs `postgres`, `redis`, and `nats` checks concurrently, returning `200 OK` (`"status": "ok"`) when all checks report `"up"`, or `503 Service Unavailable` (`"status": "degraded"`) if any check fails or times out:
    ```json
    {
      "status": "degraded",
      "service": "moderation-search",
      "version": "1.0.0",
      "timestamp": "2026-11-28T05:00:00Z",
      "checks": {
        "postgres": { "status": "up", "latency_ms": 3 },
        "redis": { "status": "up", "latency_ms": 1 },
        "nats": { "status": "down", "latency_ms": 2000, "error": "dependency check failed" }
      }
    }
    ```

## Data / DB Tables & Functions Touched
- None directly; `pool.Ping(ctx)` verifies PostgreSQL wire/pool readiness without querying `public.*` or `app_private.*` tables.

## Error Handling
- Raw dependency errors (e.g., PostgreSQL DSN hosts, Redis passwords, NATS URLs) are logged internally via `slog.Logger` inside `telemetry.Checker` and replaced with sanitized generic messages (`"dependency check failed"` or `"timeout"`) in `CheckStatus.Error` (`SEC8`, `AGENTS.md`).
- Panics inside any dependency check callback are recovered by `telemetry.Checker` and mapped to `"down"` (`503`).

## Config / Env
- Consumes `version` injected at build time via `-ldflags "-X main.version=..."` (`infra/docker/service.Dockerfile` / `services/moderation-search/Dockerfile`).
- Listener port comes from `PORT` (default `8083` in `infra/docker-compose.yml`, matching `HEALTH_PORT=8083`).

## Test Notes
- Unit tests (`health_test.go`) using `net/http/httptest` and stub `telemetry.DependencyCheck`s:
  - `GET /healthz` returns `200 OK` with `"service": "moderation-search"` even when `postgres`, `redis`, or `nats` checks fail.
  - `GET /readyz` returns `200 OK` when all three checks (`postgres`, `redis`, `nats`) pass, and `503 Service Unavailable` (`"status": "degraded"`) when any one dependency fails or exceeds `2s`.
  - Calling `checker.SetDraining(true)` switches `GET /readyz` immediately to `503` with `"status": "draining"`.
  - Verifies sensitive strings in underlying dependency errors never appear in `/readyz` response JSON.
