# `infra/redis/redis.conf`

## Purpose
Redis 7 runtime configuration for NustVerse's shared ephemeral coordination tier in local Docker Compose (`SEC4`, `REL1`, `PROJECT_CONTEXT.md`). Backs Kong Gateway's distributed rate-limiting plugin (`infra/kong/plugins/rate-limiting.yml`) and the Go API services' `middleware.Limiter` / `middleware.Verifier` short-TTL actor-status cache (`services/pkg/middleware/ratelimit.go`, `services/pkg/middleware/auth.go`), without storing primary application records, passwords, or long-lived user sessions.

**Architectural & Contradiction Reconciliation**:
- **Fixes 3 contradictions from the earlier thin stub**:
  1. **Shared Gateway + Go Service Usage (not Kong-only)**: The earlier stub stated *"Redis is NOT used for sessions, caching application data, or the DB connection pool—only Kong's rate-limiting plugin reads/writes it."* Per the expanded canonical blueprint (`services/identity-catalogue/internal/config/config.go`, `services/resource/cmd/server/main.go`, `services/moderation-search/cmd/server/main.go`, `services/pkg/telemetry/health.go`), Redis is shared across **both**:
     - **Kong Gateway** (`rate-limiting` plugin `policy: redis`) for IP rate limits across replicas (`SEC4`).
     - **Go HTTP microservices** (`identity-catalogue`, `resource`, `moderation-search`) via `github.com/redis/go-redis/v9` (`REDIS_ADDR`, `REDIS_DB`, `REDIS_KEY_PREFIX`) for defence-in-depth rate limiting (`DefaultIPPolicy`, `ActorOrIPPolicy`), short-TTL (`15s`–`30s` `STATUS_CACHE_TTL`) verified-student/role/suspension state caching (`InvalidateActorCache` on profile/role/suspension mutations), and `/readyz` `RedisPingCheck`.
     - Redis still **never** stores PostgreSQL primary records, user passwords (`Supabase Auth` owns credentials per `AUTH5`/`AGENTS.md`), or session cookies.
  2. **Local Loopback Security Discipline (`AGENTS.md`, `local-development.md`)**: `bind 0.0.0.0` + `protected-mode no` inside `redis.conf` is permitted **only** inside the private `nustverse-dev` Docker bridge network where `infra/docker-compose.yml` publishes `127.0.0.1:6379:6379` (never `0.0.0.0:6379`). Production AKS (`infra/k8s/keda-and-hpa.yml`) uses Azure Cache for Redis over TLS (`6380`, `REDIS_TLS=true`, strong password injected from secrets, never this unauthenticated dev file).
  3. **Env Alignment (`infra/.env.example`)**: Aligns `redis:6379` with `REDIS_ADDR=redis:6379`, `REDIS_DB=0`, `REDIS_TLS=false`, `REDIS_KEY_PREFIX=nustverse` expected by `services/*/cmd/server/main.go` (flagging that `infra/.env.example` should document `REDIS_*` alongside `DATABASE_URL` and `NATS_URL`).

## Imports / Base Software & Dependencies
- **Container image**: `redis:7-alpine` (matches `infra/docker-compose.yml`).
- **Go client SDK**: `github.com/redis/go-redis/v9` (used by `services/identity-catalogue`, `services/resource`, `services/moderation-search`, and `services/pkg/telemetry/health.go`).
- **Kong integration**: Kong built-in `rate-limiting` plugin (`kong:3.7-ubuntu`) configured with `policy: redis`.

## Exports / Configuration Directives
```conf
# infra/redis/redis.conf — Local Docker Compose configuration (Redis 7.x)

# Network & container isolation (Docker Compose publishes 127.0.0.1:6379:6379 ONLY)
bind 0.0.0.0
port 6379
protected-mode no
tcp-backlog 511
timeout 0
tcp-keepalive 60

# Ephemeral state only: disable RDB snapshots and AOF in local development
save ""
appendonly no

# Memory ceiling & eviction for TTL-based rate-limit buckets and actor status cache
maxmemory 128mb
maxmemory-policy allkeys-lru
maxmemory-samples 5

# Connection & database limits
databases 16
maxclients 1024

# Logging (stdout for Docker logs)
loglevel notice
logfile ""
```

## Connections to Other Files
- Mounted read-only into the `redis` service (`redis:7-alpine`) in `infra/docker-compose.yml`:
  - Volume mount: `./redis/redis.conf:/usr/local/etc/redis/redis.conf:ro`
  - Command: `["redis-server", "/usr/local/etc/redis/redis.conf"]`
  - Host port binding: `127.0.0.1:6379:6379`
  - Healthcheck: `["CMD", "redis-cli", "ping"]` -> `PONG`
- Read/written by Kong's rate-limiting plugin defined in `infra/kong/plugins/rate-limiting.yml` and `infra/kong/kong.yml` (`redis_host: redis`, `redis_port: 6379`).
- Connected to at startup (`newRedisClient`) by:
  - `services/identity-catalogue/cmd/server/main.go` (`:8081`) — rate limiting + actor cache + `InvalidateActorCache`
  - `services/resource/cmd/server/main.go` (`:8082`) — rate limiting (`download_sign`) + actor cache read
  - `services/moderation-search/cmd/server/main.go` (`:8083`) — rate limiting (`search` 60/min) + actor cache read
- Probed on `GET /readyz` via `telemetry.RedisPingCheck("redis", 2*time.Second, rdb)` (`services/pkg/telemetry/health.go`).
- Production AKS replaces this local container with managed **Azure Cache for Redis** (`REDIS_TLS=true`, port `6380`, secret-injected `REDIS_PASSWORD`) referenced by `infra/k8s/keda-and-hpa.yml`.

## Endpoints / Logic Owned
- **Container Protocol Port**:
  - `6379/tcp` (RESP3/RESP2): reachable inside `nustverse-dev` at `redis:6379` and on local host strictly via `127.0.0.1:6379`.
- **Health Probe Command**:
  - `PING` -> returns `+PONG` (used by Docker `service_healthy` gate before `kong`, `identity-catalogue`, `resource`, and `moderation-search` start).
- **Key Namespaces & Memory Behavior**:
  - **Kong rate-limiting keys**: per-IP 60s window counters managed by Kong (`ratelimit:<service/route>:<ip>:<period>`).
  - **Go `middleware.Limiter` keys**: `${REDIS_KEY_PREFIX}:rl:<policy>:<key>:<window>`.
  - **Go `middleware.Verifier` actor cache**: `${REDIS_KEY_PREFIX}:actor:<user_uuid>` with short `STATUS_CACHE_TTL` (`15s`–`30s`, invalidated proactively on `PUT /api/v1/me/profile`, batch change, role grant/revoke, and user suspension/unsuspension).
  - `maxmemory 128mb` + `allkeys-lru` guarantees that sudden search bursts or high cardinality IP scans evict oldest keys cleanly rather than returning `OOM` errors to Kong or Go HTTP handlers.
- **Logical DB Partitioning**:
  - `databases 16` allows separating Kong (`db 0` default) and Go service keys via `REDIS_DB` or `REDIS_KEY_PREFIX` (`nustverse`) if desired.

## DB Tables & Volumes Touched
- **PostgreSQL tables**: None (Redis is strictly separate from PostgreSQL 17.12).
- **Docker volumes**: None in local development (`save ""`, `appendonly no` — ephemeral rate-limit counters and `15s`–`30s` actor caches rebuild automatically on container restart). In production AKS (`Azure Cache for Redis`), persistence/HA is managed by the Azure Basic/Standard tier SLA.

## Error Handling
- Syntax or invalid directive errors cause `redis-server` to exit non-zero at startup before passing Docker `healthcheck`.
- If Redis stops or becomes unreachable at runtime:
  - `/readyz` on `identity-catalogue`, `resource`, and `moderation-search` transitions to HTTP `503 {"status":"degraded"}` (`RedisPingCheck` timeout `2s`) so Kubernetes stops routing new traffic until Redis recovers.
  - Kong `rate-limiting` (`fault_tolerant: true` in `infra/kong/plugins/rate-limiting.yml`) fails open rather than dropping all student API traffic (`REL1`).
  - `middleware.Verifier` falls back to authoritative PostgreSQL actor lookup if a Redis cache read errors.

## Config / Env Vars
- Local file consumes no env expansion directly (mounted static file in `infra/docker-compose.yml`).
- Client connections across Go services and Kong consume (via `infra/.env.example` / `services/pkg/config/config.go` / Kubernetes Secrets):
  - `REDIS_ADDR` (`redis:6379` in Compose; `<name>.redis.cache.windows.net:6380` in AKS)
  - `REDIS_PASSWORD` (empty in local dev; required secret in staging/production)
  - `REDIS_DB` (default `0`)
  - `REDIS_TLS` (`false` in local dev; `true` in staging/production)
  - `REDIS_KEY_PREFIX` (default `"nustverse"`)
  - `RATE_LIMIT_RPM` (`60` for `moderation-search`, `120` for `identity-catalogue`/`resource`)
  - `STATUS_CACHE_TTL` (`15s`–`30s`)

## Test Notes
- **Config syntax & startup test**:
  - `docker run --rm -v "$PWD/infra/redis/redis.conf:/usr/local/etc/redis/redis.conf:ro" redis:7-alpine redis-server /usr/local/etc/redis/redis.conf --loglevel warning` starts cleanly and responds `PONG` to `redis-cli -h 127.0.0.1 -p 6379 ping`.
- **Host binding verification**:
  - Verify `docker compose ps` binds `127.0.0.1:6379->6379/tcp` (never `0.0.0.0:6379`).
- **Eviction & TTL verification**:
  - `redis-cli CONFIG GET maxmemory maxmemory-policy save` returns `134217728` (`128mb`), `allkeys-lru`, and `""` (empty save string).
- **Readiness failure check**:
  - Stopping the `redis` container causes `GET /readyz` on Go services to return `503 degraded` within `2s`, while Kong continues serving when `fault_tolerant: true` is set.
