# `services/pkg/telemetry/health.go`

## Purpose
Provides Kubernetes-compatible liveness (`/healthz`), readiness (`/readyz`), graceful drain signaling, and lightweight worker health HTTP serving across all NustVerse Go HTTP microservices (`identity-catalogue`, `resource`, `moderation-search`) and background workers (`worker-file-check`, `worker-notification`) (`REL1`, `MNT1`, `SEC8`). Ensures pod traffic and load-balancer endpoints drain cleanly (`503 draining`) on `SIGINT`/`SIGTERM` before closing PostgreSQL, Redis, and NATS connections.

## Imports
- `context`
- `errors`
- `log/slog`
- `net/http`
- `reflect`
- `sync`
- `sync/atomic`
- `time`
- `github.com/go-chi/chi/v5`
- `github.com/redis/go-redis/v9`
- `github.com/nustverse/nustverse/services/pkg/httputil`

## Exports
```go
package telemetry

type Pinger interface {
	Ping(ctx context.Context) error
}

type CheckFunc func(ctx context.Context) error

type DependencyCheck struct {
	Name    string
	Timeout time.Duration
	Check   CheckFunc
}

type CheckStatus struct {
	Status    string `json:"status"` // "up" | "down"
	LatencyMs int64  `json:"latency_ms"`
	Error     string `json:"error,omitempty"`
}

type HealthReport struct {
	Status    string                 `json:"status"` // "ok" | "draining" | "degraded"
	Service   string                 `json:"service"`
	Version   string                 `json:"version,omitempty"`
	Timestamp time.Time              `json:"timestamp"`
	Checks    map[string]CheckStatus `json:"checks,omitempty"`
}

type Checker struct {
	serviceName string
	version     string
	draining    atomic.Bool
	mu          sync.RWMutex
	checks      []DependencyCheck
	logger      *slog.Logger
}

func NewChecker(serviceName, version string, logger *slog.Logger, checks ...DependencyCheck) *Checker
func (c *Checker) AddCheck(check DependencyCheck)
func (c *Checker) SetDraining(draining bool)
func (c *Checker) IsDraining() bool
func (c *Checker) CheckReady(ctx context.Context) (bool, HealthReport)
func (c *Checker) LivenessHandler() http.HandlerFunc
func (c *Checker) ReadinessHandler() http.HandlerFunc
func (c *Checker) Mount(r chi.Router)

func PingerCheck(name string, timeout time.Duration, p Pinger) DependencyCheck
func RedisPingCheck(name string, timeout time.Duration, rdb *redis.Client) DependencyCheck
func FuncCheck(name string, timeout time.Duration, fn CheckFunc) DependencyCheck

func ServeHealth(ctx context.Context, addr string, checker *Checker, logger *slog.Logger) error
```

Internal helpers:
```go
const defaultCheckTimeout = 2 * time.Second

func isNilInterface(v any) bool
func sanitizeCheckError(err error) string
func runSingleCheck(ctx context.Context, chk DependencyCheck) (CheckStatus, error)
```

## Connections to Other Files
- Uses `httputil.WriteJSON` from `services/pkg/httputil/response.go` to emit `Content-Type: application/json; charset=utf-8` and `X-Content-Type-Options: nosniff`.
- Mounted at root (`/healthz`, `/readyz`) by `internal/router/router.go` in `identity-catalogue`, `resource`, and `moderation-search` (bypassing `Authenticate`, `RequireCompleteProfile`, and `Limiter` so Docker/AKS/Kong probes never fail with `401` or `429`), and wrapped by service-level health helpers (`services/resource/internal/handler/health.go`, `services/moderation-search/internal/handler/health.go`, `services/identity-catalogue/internal/handler/health.go`).
- Wired in `cmd/server/main.go` across all 3 HTTP services:
  - `identity-catalogue` (`:8081`): `postgres` (`*db.Pool`), `redis` (`*redis.Client`)
  - `resource` (`:8082`): `postgres` (`*db.Pool`), `redis` (`*redis.Client`), `nats` (`*events.Client`)
  - `moderation-search` (`:8083`): `postgres` (`*db.Pool`), `redis` (`*redis.Client`), `nats` (`*events.Client`)
- Executed via `ServeHealth` inside `errgroup` on `:8080` (`HEALTH_ADDR`) in background workers:
  - `services/worker-file-check/cmd/worker/main.go`: `postgres`, `nats`, `clamav` (`scanner.ClamAVClient.Ping`)
  - `services/worker-notification/cmd/worker/main.go`: `postgres`, `nats`
- Probe paths (`/healthz`, `/readyz`) and ports (`8080`–`8083`) match `infra/docker/service.Dockerfile`, `infra/docker-compose.yml`, and `infra/k8s/keda-and-hpa.yml`.

## Endpoints / Logic Owned
- **`GET /healthz` (`LivenessHandler`)**:
  - Intentionally does **not** probe external dependencies (PostgreSQL/Redis/NATS/ClamAV) so transient downstream restarts do not trigger Kubernetes `CrashLoopBackOff` pod restarts.
  - Sets `Cache-Control: no-store` and returns `200 OK`:
    ```json
    {
      "status": "ok",
      "service": "resource",
      "version": "1.0.0",
      "timestamp": "2026-11-28T11:45:00Z"
    }
    ```
- **`GET /readyz` (`ReadinessHandler`)**:
  - Sets `Cache-Control: no-store`.
  - If `c.IsDraining()` is `true` (set on `SIGINT`/`SIGTERM` prior to `srv.Shutdown`), immediately returns `503 Service Unavailable` without invoking dependency checks:
    ```json
    {
      "status": "draining",
      "service": "resource",
      "version": "1.0.0",
      "timestamp": "2026-11-28T11:45:00Z"
    }
    ```
  - Otherwise runs `c.CheckReady(r.Context())`:
    - Executes all registered `DependencyCheck` callbacks concurrently (`sync.WaitGroup`), each bounded by `chk.Timeout` (defaulting to `2 * time.Second` if `<= 0`).
    - Returns `200 OK` (`"status": "ok"`) when all checks pass, or `503 Service Unavailable` (`"status": "degraded"`) if any check fails, times out, or panics:
      ```json
      {
        "status": "degraded",
        "service": "resource",
        "version": "1.0.0",
        "timestamp": "2026-11-28T11:45:00Z",
        "checks": {
          "postgres": { "status": "up", "latency_ms": 3 },
          "redis": { "status": "up", "latency_ms": 1 },
          "nats": { "status": "down", "latency_ms": 2000, "error": "timeout" }
        }
      }
      ```
- **`Mount(r chi.Router)`**:
  - Registers `r.Get("/healthz", c.LivenessHandler())` and `r.Get("/readyz", c.ReadinessHandler())`.
- **Helper Check Constructors (`PingerCheck`, `RedisPingCheck`, `FuncCheck`)**:
  - `PingerCheck` and `RedisPingCheck` check `isNilInterface(p)` / `rdb == nil` (guarding against typed nil pointers such as `(*db.Pool)(nil)`) and return an explicit error without panicking if uninitialized.
- **`ServeHealth`**:
  - Defaults `addr` to `":8080"` if empty; builds a `chi.NewRouter()`, calls `checker.Mount(r)`, and starts `http.Server` (`ReadHeaderTimeout: 5 * time.Second`, `ReadTimeout: 5 * time.Second`, `WriteTimeout: 10 * time.Second`, `IdleTimeout: 30 * time.Second`).
  - Blocks until `ctx.Done()` (or listener error), marks `checker.SetDraining(true)`, and shuts down cleanly within a `5 * time.Second` bounded shutdown context.

## DB Tables & Columns Touched
- None directly; invokes `Ping(ctx)` on injected `*db.Pool` (`services/pkg/db/postgres.go`), `*redis.Client`, `*events.Client`, or `*scanner.ClamAVClient` without querying `public.*` or `app_private.*` tables.

## Error Handling
- Recovers from panics inside individual `DependencyCheck` callbacks and converts them into `"down"` status (`503`) rather than crashing the health endpoint.
- Logs raw dependency errors internally via `c.logger.Warn` (`service`, `check`, `latency_ms`, `error`) and emits only sanitized generic messages (`"timeout"` on `context.DeadlineExceeded`, `"dependency check failed"` otherwise) in `CheckStatus.Error`, ensuring PostgreSQL DSNs, passwords, Redis credentials, and internal hostnames are never exposed on unauthenticated probe endpoints (`SEC8`, `AGENTS.md`).
- `ServeHealth` treats `http.ErrServerClosed` during graceful shutdown as `nil`.

## Config / Env Vars
- `ServiceName` (`identity-catalogue`, `resource`, `moderation-search`, `worker-file-check`, `worker-notification`) and build-time `version` (`-ldflags "-X main.version=..."` from `infra/docker/service.Dockerfile`).
- Workers pass `HEALTH_ADDR` (default `":8080"`). HTTP services mount directly on `PORT` (`8081`, `8082`, `8083`).

## Test Notes
- Unit tests (`health_test.go` using `net/http/httptest`):
  - `LivenessHandler` returns `200` (`status == "ok"`, `Cache-Control: no-store`) even when a dependency check is failing.
  - `ReadinessHandler` returns `200` when all checks pass, `503` (`status == "degraded"`) when any check fails, times out (`"error": "timeout"`), or panics, and passes `PingerCheck` with a typed nil pointer cleanly without panicking.
  - `SetDraining(true)` causes `ReadinessHandler` to immediately return `503` (`status == "draining"`) without running dependency checks.
  - Verifies raw error strings containing `"postgresql://user:secret@host"` never appear in `/readyz` response JSON.
  - `ServeHealth` serves `/healthz` and `/readyz` on an ephemeral `127.0.0.1:0` listener and shuts down cleanly when `ctx` is cancelled.
