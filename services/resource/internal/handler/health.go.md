# `services/resource/internal/handler/health.go`

## Purpose
Exposes service-specific HTTP liveness (`/healthz`) and readiness (`/readyz`) probe handlers and dependency check wiring for the `resource` microservice (`REL1`, `MNT1`, `SEC8`). Wraps the shared `services/pkg/telemetry` `Checker` with `resource`'s runtime infrastructure dependencies—PostgreSQL, Redis, and NATS JetStream—fixing the earlier stub's path and storage-coupling mismatches.

**Architectural & Contradiction Reconciliation**:
- Fixes three contradictions from the earlier thin stub:
  1. **Canonical probe paths (`/healthz` and `/readyz`)**: Matches `services/pkg/telemetry/health.go`, `services/moderation-search/internal/handler/health.go`, `infra/docker/service.Dockerfile`, `infra/docker-compose.yml`, and `infra/k8s/keda-and-hpa.yml` (superseding `/health/live` and `/health/ready`, which the router may optionally mount only as compatibility aliases to `Live` and `Ready`).
  2. **Provider-agnostic readiness checks (`postgres`, `redis`, `nats` — no `MinIO BucketExists`)**: Matches `services/resource/cmd/server/main.go` (`Registers postgres, redis, and nats checks in telemetry.NewChecker`) and `services/pkg/telemetry/health.go`. Calling `minio.BucketExists` inside `/readyz` violated `AGENTS.md` storage-provider abstraction (`MinIO` vs `Azure Blob SAS`), was unsupported by `storage.Client` (`services/pkg/storage/storage.go`), and would generate avoidable storage API calls on every 10s Kubernetes probe across scaled pods. Storage reachability is validated at startup by `storage.NewClient` and surfaced on presign/stat calls.
  3. **Includes Redis check**: Adds `telemetry.RedisPingCheck("redis", ...)` because `resource` relies on Redis (`middleware.NewVerifier` actor status cache and `middleware.NewLimiter` download-sign / IP rate limits).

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
- Delegates probe orchestration, concurrent dependency execution, panic recovery, draining state, and sanitized JSON serialization to `services/pkg/telemetry/health.go` (`telemetry.Checker`, `PingerCheck`, `RedisPingCheck`).
- Constructed in `services/resource/cmd/server/main.go` with build-time `version`, `*db.Pool` (`services/pkg/db/postgres.go`), `*redis.Client`, `*events.Client` (`services/pkg/events/nats.go`), and `*slog.Logger`.
- Mounted at root in `services/resource/internal/router/router.go` **outside** `Authenticate`, `RequireCompleteProfile`, and `DefaultIPPolicy` rate-limit middleware groups so Kubernetes, Docker `HEALTHCHECK`, and Kong active health checks never receive `401` or `429`.
- Probe paths match `infra/docker/service.Dockerfile` (`SERVICE=resource`, `HEALTH_PORT=8082`), `services/resource/Dockerfile`, and `infra/k8s/keda-and-hpa.yml`.
- Mirrors `services/moderation-search/internal/handler/health.go`.

## Endpoints / Logic Owned
- **`NewHealthChecker`**:
  - Builds `*telemetry.Checker` for service `"resource"` with three `2s`-bounded (`DefaultHealthCheckTimeout`) `DependencyCheck` entries:
    1. `"postgres"`: `telemetry.PingerCheck("postgres", DefaultHealthCheckTimeout, pool)` (`pool.Ping(ctx)`).
    2. `"redis"`: `telemetry.RedisPingCheck("redis", DefaultHealthCheckTimeout, rdb)` (`rdb.Ping(ctx).Err()`).
    3. `"nats"`: `telemetry.PingerCheck("nats", DefaultHealthCheckTimeout, natsClient)` (if `natsClient != nil`, verifies NATS connection status and `NUSTVERSE_EVENTS` JetStream stream availability needed by `OutboxRelay`).
- **`GET /healthz` (`Live`)**:
  - Unauthenticated liveness probe (`telemetry.Checker.LivenessHandler()`).
  - Never queries PostgreSQL, Redis, NATS, or object storage so transient downstream restarts do not trigger pod CrashLoopBackOff restarts.
  - Always returns `200 OK` (`Content-Type: application/json; charset=utf-8`, `X-Content-Type-Options: nosniff`) while the HTTP server is accepting connections:
    ```json
    {
      "status": "ok",
      "service": "resource",
      "version": "1.0.0",
      "timestamp": "2026-11-28T05:00:00Z"
    }
    ```
- **`GET /readyz` (`Ready`)**:
  - Unauthenticated readiness probe (`telemetry.Checker.ReadinessHandler()`).
  - Returns `503 Service Unavailable` immediately when `checker.IsDraining()` is `true` (set on `SIGINT`/`SIGTERM` prior to `srv.Shutdown` in `services/resource/cmd/server/main.go`):
    ```json
    {
      "status": "draining",
      "service": "resource",
      "version": "1.0.0",
      "timestamp": "2026-11-28T05:00:00Z"
    }
    ```
  - Otherwise runs `postgres`, `redis`, and `nats` checks concurrently, returning `200 OK` (`"status": "ok"`) when all pass, or `503 Service Unavailable` (`"status": "degraded"`) if any check fails or times out:
    ```json
    {
      "status": "degraded",
      "service": "resource",
      "version": "1.0.0",
      "timestamp": "2026-11-28T05:00:00Z",
      "checks": {
        "postgres": { "status": "up", "latency_ms": 2 },
        "redis": { "status": "up", "latency_ms": 1 },
        "nats": { "status": "down", "latency_ms": 2000, "error": "dependency check failed" }
      }
    }
    ```
- **`Mount(r chi.Router)`**:
  - Calls `h.checker.Mount(r)` registering `GET /healthz` and `GET /readyz` (and optionally `r.Get("/health/live", h.Live)` / `r.Get("/health/ready", h.Ready)` compatibility aliases).

## Data / DB Tables & Functions Touched
- None directly; `pool.Ping(ctx)` checks PostgreSQL pool health without reading or writing `public.*` or `app_private.*` objects.

## Error Handling
- Raw dependency errors (PostgreSQL DSN hosts/passwords, Redis auth strings, NATS server URLs) are logged internally via `slog.Logger` inside `telemetry.Checker` and masked with sanitized generic text (`"dependency check failed"` or `"timeout"`) in `CheckStatus.Error` (`SEC8`, `AGENTS.md`).
- Panics inside dependency check callbacks are recovered by `telemetry.Checker` and converted to `"down"` (`503`).

## Config / Env
- Consumes `version` injected at build time via `-ldflags "-X main.version=..."` (`infra/docker/service.Dockerfile` / `services/resource/Dockerfile`).
- HTTP server listener port comes from `PORT` (default `8082` in `infra/docker-compose.yml`, matching `HEALTH_PORT=8082` and legacy `RS_PORT=8082` in `infra/.env.example`).

## Test Notes
- Unit tests (`health_test.go`) using `net/http/httptest` and stub `telemetry.DependencyCheck`s:
  - `GET /healthz` returns `200 OK` with `"service": "resource"` even when `postgres`, `redis`, or `nats` checks fail.
  - `GET /readyz` returns `200 OK` when `postgres`, `redis`, and `nats` checks pass, and `503 Service Unavailable` (`"status": "degraded"`) when any one dependency fails or exceeds `2s`.
  - Calling `checker.SetDraining(true)` switches `GET /readyz` immediately to `503` with `"status": "draining"`.
  - Verifies raw DSNs, secrets, or internal hostnames in dependency errors never appear in `/readyz` HTTP JSON output.
