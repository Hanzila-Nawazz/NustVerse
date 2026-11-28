# Blueprint: `services/identity-catalogue/internal/handler/health.go`

## Purpose
Implements the `GET /health` liveness/readiness endpoint for the **identity-catalogue** service. The handler pings the PostgreSQL pool and (optionally) the NATS connection to verify that the service's critical dependencies are reachable. It returns a JSON body with individual component statuses so orchestrators (Docker healthcheck, Kubernetes liveness probe, Kong upstreams) can determine whether to route traffic.

This handler is registered **without** JWT middleware so it can be called by infrastructure probes without credentials (see `services/identity-catalogue/internal/router/router.go`).

---

## Package

```go
package handler
```

---

## Imports

```go
import (
    "encoding/json"
    "net/http"
    "time"

    "github.com/nustverse/services/pkg/db"       // services/pkg/db/pool.go — pool ping interface
    "github.com/nustverse/services/pkg/httputil"  // services/pkg/httputil/response.go — WriteJSON/WriteError
)
```

---

## Exports

```go
// HealthHandler serves GET /health.
type HealthHandler struct {
    pool DBPinger          // *pgxpool.Pool wrapped in an interface for testability
}

// DBPinger is the minimal interface the health handler needs.
type DBPinger interface {
    Ping(ctx context.Context) error
}

// NewHealthHandler creates a HealthHandler.
func NewHealthHandler(pool DBPinger) *HealthHandler

// ServeHTTP implements http.Handler.
func (h *HealthHandler) ServeHTTP(w http.ResponseWriter, r *http.Request)

// HandleHealth is a plain http.HandlerFunc alternative (for routers that prefer functions).
func (h *HealthHandler) HandleHealth(w http.ResponseWriter, r *http.Request)
```

---

## Request / Response

### `GET /health`

**No authentication required.**

**Success response — `200 OK`**
```json
{
  "status": "ok",
  "timestamp": "2026-11-28T10:00:00Z",
  "components": {
    "database": "ok"
  }
}
```

**Degraded response — `503 Service Unavailable`**
```json
{
  "status": "degraded",
  "timestamp": "2026-11-28T10:00:00Z",
  "components": {
    "database": "unreachable: context deadline exceeded"
  }
}
```

---

## Implementation logic

```go
func (h *HealthHandler) HandleHealth(w http.ResponseWriter, r *http.Request) {
    // Allow at most 3 s for the probe.
    ctx, cancel := context.WithTimeout(r.Context(), 3*time.Second)
    defer cancel()

    type componentStatus map[string]string

    components := componentStatus{}
    overall := "ok"

    // Database ping.
    if err := h.pool.Ping(ctx); err != nil {
        components["database"] = "unreachable: " + err.Error()
        overall = "degraded"
    } else {
        components["database"] = "ok"
    }

    code := http.StatusOK
    if overall != "ok" {
        code = http.StatusServiceUnavailable
    }

    httputil.WriteJSON(w, code, map[string]any{
        "status":     overall,
        "timestamp":  time.Now().UTC().Format(time.RFC3339),
        "components": components,
    })
}
```

---

## Connections to other files

| File | Relationship |
|---|---|
| `services/identity-catalogue/internal/router/router.go` | Registers `GET /health` → `HealthHandler.HandleHealth` without auth middleware |
| `services/identity-catalogue/cmd/server/main.go` | Constructs `NewHealthHandler(pool)` and passes it to the router |
| `services/pkg/db/pool.go` | Provides `*pgxpool.Pool` which implements `DBPinger` |
| `services/pkg/httputil/response.go` | `WriteJSON(w, code, body)` helper used for all responses |
| `services/pkg/telemetry/health.go` | Shared telemetry utilities (the identity-catalogue handler may embed or delegate here if the pkg version is used instead — confirm during integration) |
| `infra/docker-compose.yml` | Docker healthcheck calls `GET http://identity-catalogue:8080/health` |
| `infra/kong/kong.yml` | Kong upstream health check is `/health` with no auth plugin |

---

## Endpoints owned

| Method | Path | Auth | Description |
|---|---|---|---|
| `GET` | `/health` | None | Liveness + readiness probe |

---

## DB tables touched

None (only `pgxpool.Pool.Ping()` — a lightweight round-trip query, no application tables).

---

## Error handling

| Scenario | HTTP status | Body |
|---|---|---|
| DB ping succeeds | `200 OK` | `{ "status": "ok", ... }` |
| DB ping times out or errors | `503 Service Unavailable` | `{ "status": "degraded", "components": { "database": "<error>" } }` |
| Unexpected panic | Recovered by middleware; `500 Internal Server Error` |

The handler never returns `500` on its own — it treats all infrastructure failures as `503` to allow the orchestrator to restart or re-route.

---

## Config / env vars

None consumed directly by the handler. The database pool is fully configured by the time `NewHealthHandler` is called (pool DSN comes from `DATABASE_URL` via `services/pkg/config/config.go`).

---

## Test notes

- **Unit (pool OK)**: inject a mock `DBPinger` returning `nil`; call `HandleHealth`; assert `200` and `{ "status": "ok" }`.
- **Unit (pool fail)**: inject a mock returning an error; assert `503` and `"database": "unreachable: ..."`.
- **Unit (timeout)**: inject a slow mock (sleeps > 3 s); assert `503` received promptly (within ~3.1 s).
- **Integration**: run the identity-catalogue service against a local PostgreSQL; `curl /health` returns `200`.
- **Integration (DB down)**: stop PostgreSQL; `curl /health` returns `503`.
- Confirm Kong upstream health-check removes the backend from rotation when it returns `503`.
- Coverage: this file alone should be trivially above 60% (MNT2).
