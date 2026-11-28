# `identity-catalogue/internal/handler/health.go`

**Purpose**: Health and readiness check endpoints used by Kong, AKS readiness probes, and Docker Compose `healthcheck`.

## Endpoints

| Method | Path | Auth | Description |
|---|---|---|---|
| `GET` | `/health/live` | None | Liveness: returns `200 { "status": "ok" }` immediately |
| `GET` | `/health/ready` | None | Readiness: pings the DB pool; returns `200` if healthy, `503` if not |

## Notes
- Liveness never checks external dependencies—it only proves the process is running.
- Readiness checks `pool.Ping(ctx)` with a 2 s timeout. Used by Kong's upstream health check to remove unhealthy pods.
