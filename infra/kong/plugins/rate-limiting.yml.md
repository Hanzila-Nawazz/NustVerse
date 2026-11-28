# `infra/kong/plugins/rate-limiting.yml`

## Purpose
Declarative Kong Gateway `rate-limiting` plugin configuration enforcing distributed IP-based burst protection (`SEC4`, `PER1`, `REL1`) backed by Redis (`infra/redis/redis.conf` locally; Azure Cache for Redis in AKS). Protects search and API endpoints consistently across multiple Kong pod replicas while keeping daily upload quota enforcement (`15/day/user`, `UPL8`) in PostgreSQL and login throttling in Supabase Auth.

**Architectural & Contradiction Reconciliation**:
- **Fixes 5 contradictions across the earlier stub and sibling files**:
  1. **Canonical `/api/v1/*` paths (not `/api/*`)**: Matches `services/*/internal/router/router.go`, `frontend/src/lib/api/client.ts`, and `services/moderation-search/internal/handler/search.go`:
     - `GET /api/v1/search` -> **`60 req/min/IP`** (`SEC4` search burst limit).
     - All `/api/v1/*` routes -> **`300 req/min/IP`** global safety net.
     - Optional auth-proxy `/api/v1/auth/*` (if Kong proxies Supabase Auth endpoints) -> **`5 req/min/IP`** (`SEC4`), though direct Supabase Auth (`/auth/v1/*`) already enforces GoTrue's built-in rate limits.
  2. **Health probes bypass rate limiting (`REL1`)**: `/healthz` and `/readyz` (plus legacy `/health/*` aliases) MUST NOT be rate-limited (`plugins: []` on probe routes, or route-scoped attachment excluding probe routes) so Docker and AKS kubelet probes never receive `429 Too Many Requests`. Also note `POST /internal/auth/hooks/before-user-created` (`identity-catalogue`) is internal-only and must never be exposed on public Kong routes.
  3. **Production AKS Redis TLS & Auth (`infra/k8s/keda-and-hpa.yml`, `infra/kong/plugins/jwt.yml`)**: Replaces hardcoded unauthenticated `redis_host: redis` / `redis_port: 6379` with Kong `{{ env ... }}` placeholders (`REDIS_HOST`, `REDIS_PORT`, `REDIS_PASSWORD`, `REDIS_SSL`, `REDIS_DB`) matching `jwt.yml` (`_format_version: "3.0"`), so AKS deployments connect securely to Azure Cache for Redis over TLS (`6380`).
  4. **Correct daily upload quota figure (`15/day`, `UPL8`, NOT `30/day`)**: Corrects the erroneous `"30 upload submissions / day"` comment in `services/pkg/middleware/ratelimit.go.md`; `public.platform_settings.daily_upload_limit` is **`15`** new uploads/day/user in `Asia/Karachi` (`20261125000200`, `20261125000300`), enforced in PostgreSQL `app_private.submit_resource`, not at Kong.
  5. **Real client IP & `Retry-After` contract (`frontend/src/lib/api/client.ts`)**: Requires `limit_by: ip` paired with Kong `trusted_ips` / `real_ip_header: X-Forwarded-For` behind AKS Ingress, and `hide_client_headers: false` so Kong emits `Retry-After` and `X-RateLimit-*` headers parsed by `client.ts` (`ApiError.retryAfterSeconds`).

## Imports / Base Software & Dependencies
- **Gateway engine**: Kong Gateway `3.7` (`kong:3.7-ubuntu` in `infra/docker-compose.yml`; Kong Ingress/Helm in AKS UAE North).
- **Bundled Kong plugin**: `rate-limiting` (Kong standard plugin supporting `policy: redis`).
- **State store**: Redis 7 (`infra/redis/redis.conf` locally; Azure Cache for Redis in AKS).

## Exports / Declarative Configuration Fragments
```yaml
# infra/kong/plugins/rate-limiting.yml
# Kong >= 3.4 DB-less declarative plugin stanzas merged into infra/kong/kong.yml.
_format_version: "3.0"

# 1. Global /api/v1/* safety-net plugin (attached to protected API services/routes, NOT /healthz or /readyz)
plugins:
  - name: rate-limiting
    enabled: true
    # Attach to API services (`identity-catalogue`, `resource`, `moderation-search`) in kong.yml
    # rather than globally on `/healthz`/`/readyz` and SSR `frontend` static assets.
    config:
      minute: 300
      policy: redis
      limit_by: ip
      redis_host: "{{ env \"REDIS_HOST\" }}"           # local: "redis", prod: "<cache>.redis.cache.windows.net"
      redis_port: 6379                                 # override via env/Helm to 6380 in AKS
      redis_password: "{{ env \"REDIS_PASSWORD\" }}"   # empty/null in local dev, secret in AKS
      redis_database: 0
      redis_ssl: false                                 # true in staging/prod Azure Cache for Redis
      redis_ssl_verify: true
      redis_timeout: 2000                              # 2s max Redis RTT before fault_tolerant fallback
      fault_tolerant: true                             # REL1: fail open if Redis transiently restarts
      hide_client_headers: false                       # emit Retry-After & X-RateLimit-Remaining-Minute
      error_code: 429
      error_message: "API rate limit exceeded"

# 2. Route-scoped stricter override for Search (`SEC4`: 60 req/min/IP)
# Applied directly on the `/api/v1/search` route in infra/kong/kong.yml:
# - name: rate-limiting
#   route: moderation-search-search
#   config:
#     minute: 60
#     policy: redis
#     limit_by: ip
#     redis_host: "{{ env \"REDIS_HOST\" }}"
#     redis_port: 6379
#     redis_password: "{{ env \"REDIS_PASSWORD\" }}"
#     redis_database: 0
#     redis_ssl: false
#     redis_ssl_verify: true
#     redis_timeout: 2000
#     fault_tolerant: true
#     hide_client_headers: false
#     error_code: 429
#     error_message: "Search rate limit exceeded. Please wait before searching again."
```

## Connections to Other Files
- Included/merged into `infra/kong/kong.yml` alongside `infra/kong/plugins/jwt.yml`.
- Reads/writes counters to the Redis instance configured by `infra/redis/redis.conf` (`redis:6379` in `infra/docker-compose.yml`).
- Protects upstream routes mapped to:
  - `services/identity-catalogue/internal/router/router.go` (`:8081`)
  - `services/resource/internal/router/router.go` (`:8082`)
  - `services/moderation-search/internal/router/router.go` (`:8083`, `GET /api/v1/search` at `60 req/min/IP`)
- Complemented by Go-layer defence-in-depth rate limiters (`services/pkg/middleware/ratelimit.go`: `SearchIPPolicy`, `ActorOrIPPolicy("download_sign", 60, time.Minute)`, `DefaultIPPolicy`).
- HTTP `429` responses and `Retry-After` header are parsed by `frontend/src/lib/api/client.ts` (`ApiError.isRateLimited`, `retryAfterSeconds`) and displayed by `frontend/src/app/search/page.tsx`, `frontend/src/components/resource/PreviewViewer.tsx`, and `frontend/src/app/profile/page.tsx`.
- Deployed in AKS alongside `infra/k8s/keda-and-hpa.yml`.

## Endpoints / Logic Owned

| Scope / Route | Limit | Window | Key (`limit_by`) | Notes |
|---|---|---|---|---|
| `GET /api/v1/search` (and `/api/v1/search/suggestions`) | `60` req | `60s` (`minute`) | Client IP | Protects PostgreSQL GIN/trigram search (`SEC4`, `PER1`) |
| `All /api/v1/*` API service routes | `300` req | `60s` (`minute`) | Client IP | Global safety net across `identity-catalogue`, `resource`, `moderation-search` |
| `POST /api/v1/auth/*` (only if proxied) | `5` req | `60s` (`minute`) | Client IP | Otherwise enforced natively by Supabase Auth (`SEC4`) |
| `GET /healthz`, `GET /readyz` | Unlimited | — | Bypassed | Must never return `429` to Docker/AKS probes (`REL1`) |
| `GET /` (SSR `frontend:3000` & `/_next/*`) | Unlimited (or high) | — | Excluded from API plugin | Prevents SSR static asset bursts from exhausting student API quota |

- **Response Headers Emitted on `/api/v1/*`**:
  - `X-RateLimit-Limit-Minute: 60` (or `300`)
  - `X-RateLimit-Remaining-Minute: <n>`
  - `RateLimit-Limit`, `RateLimit-Remaining`, `RateLimit-Reset`
- **Exceeded Limit Response (`429 Too Many Requests`)**:
  - Headers: `Retry-After: <seconds_until_window_reset>`
  - Body: `{"message": "Search rate limit exceeded. Please wait before searching again."}` (status `429`).

## DB Tables & Volumes Touched
- **PostgreSQL tables**: None (rate limits reside strictly in Redis; daily 15-upload quota resides separately in `public.upload_daily_usage` and `public.platform_settings` via `app_private.submit_resource`).
- **Redis state**: Ephemeral 60-second counter keys in Redis DB `0` (`infra/redis/redis.conf`).

## Error Handling
- Missing required `REDIS_HOST` environment placeholder during Kong declarative startup causes Kong to fail config parse cleanly at boot rather than silently running unthrottled.
- Transient Redis downtime (`> 2000ms` timeout or dropped TCP connection): `fault_tolerant: true` logs a Kong error and forwards the request upstream instead of returning `500` to students (`REL1` 99% availability), where Go services' `middleware.Limiter` / PostgreSQL guardrails remain active.
- Client `429` responses include `Retry-After` so `frontend/src/lib/api/client.ts` converts non-`ErrorResponse` Kong JSON into `ApiError{ status: 429, code: "rate_limited", retryAfterSeconds }`.

## Config / Env Vars
- Injected into Kong container / AKS Helm chart (from `infra/.env.local` or Kubernetes Secrets; never hardcoded):
  - `REDIS_HOST` (local: `redis`; AKS: `<name>.redis.cache.windows.net`)
  - `REDIS_PORT` (local: `6379`; AKS: `6380`)
  - `REDIS_PASSWORD` (local: `""` or unset; AKS: Azure Cache primary/secondary key or managed auth secret)
  - `REDIS_SSL` (local: `false`; AKS: `true`)
  - `KONG_TRUSTED_IPS` (e.g., `0.0.0.0/0,::/0` inside trusted private ingress VPC/Compose network so `X-Forwarded-For` drives `limit_by: ip`)

## Test Notes
- **Declarative config validation**:
  - `kong config parse infra/kong/kong.yml` exits `0` with no plugin schema errors.
- **Route limit enforcement (`SEC4`)**:
  - Send `61` rapid `GET /api/v1/search` requests from the same client IP with a valid Bearer JWT -> first `60` reach `moderation-search` (or return `200`/`403`), request #61 returns `429` with `Retry-After` header before hitting `moderation-search`.
  - Send `61` requests split across two Kong replicas sharing the same Redis instance -> combined limit enforces at `60` total (proving `policy: redis`).
- **Probe & resilience check (`REL1`)**:
  - Send `400` requests to `GET /healthz` -> all return `200 OK` (bypassed).
  - Stop `redis` container with `fault_tolerant: true` -> `GET /api/v1/catalogue/campuses` still succeeds (`200`) instead of `500`.
