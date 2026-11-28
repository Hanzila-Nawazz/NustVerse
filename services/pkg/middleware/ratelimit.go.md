# `services/pkg/middleware/ratelimit.go`

## Purpose
Provides trusted client IP resolution (`RealIP`, `ClientIP`), Redis-backed distributed defence-in-depth HTTP rate limiting (`Limiter`), and a bounded in-memory fallback (`InMemoryRateLimit`) for local/test runs without Redis (`SEC4`, `PER1`, `RES2`, `REL1`). Complements Kong Gateway's Redis `rate-limiting` plugin (`infra/kong/plugins/rate-limiting.yml`) so Go API services (`identity-catalogue`, `resource`, `moderation-search`) stay protected even if Kong is bypassed locally or fails open during a Kong-to-Redis hiccup.

**Architectural & Contradiction Reconciliation**:
- **Fixes 5 contradictions from the earlier thin stub and cross-references**:
  1. **Corrects daily upload quota (`15/day`, `UPL8`, NOT `30/day`) (`infra/kong/plugins/rate-limiting.yml.md`, `20261125000200`, `20261125000300`)**: The earlier stub claimed *"30 upload submissions / day / user"*. Per `public.platform_settings.daily_upload_limit` (`20261125000200`), the quota is **`15`** new upload submissions per day per user in `Asia/Karachi`, enforced transactionally inside PostgreSQL `app_private.submit_resource` (`public.upload_daily_usage`) — not in Redis or Kong.
  2. **Adds production Redis `*middleware.Limiter` wired by all 3 Go HTTP services (`cmd/server/main.go.md`, `router.go.md`, `redis.conf.md`)**: Replaces the dev-only stub with `NewLimiter(rdb *redis.Client, cfg config.RedisConfig, logger *slog.Logger) *Limiter`, exposing `DefaultIPPolicy()`, `SearchIPPolicy()`, `IPPolicy(name, limit, window)`, `ActorOrIPPolicy(name, limit, window)`, and `Middleware(policy)`. Uses atomic Redis Lua fixed-window increments keyed as `${REDIS_KEY_PREFIX}:rl:<policy>:<key>:<window>` (`infra/redis/redis.conf.md`).
  3. **Adds `RealIP(trustProxy bool)` & `ClientIP` (`router.go.md`, `SEC4`)**: `services/resource/internal/router/router.go.md` and `services/moderation-search/internal/router/router.go.md` mount `middleware.RealIP(deps.Config.Server.TrustProxy)` globally before `AccessLog` and rate limiting. Reads `X-Real-IP` / `X-Forwarded-For` **only** when `TRUST_PROXY=true` (behind Kong), preventing attackers from spoofing headers when `TRUST_PROXY=false`. *(Note: keeps `ActorOrIPPolicy(name, limit, window)` 3-argument signature matching `router.go.md` line 98 and `rate-limiting.yml.md` line 78 because `RealIP` resolves client IP upstream; `WithTrustProxy(bool)` configures direct fallback behavior.)*
  4. **Standardized `429 rate_limited` + `Retry-After` response (`httputil/response.go.md`, `client.ts.md`)**: Emits `X-RateLimit-Limit`, `X-RateLimit-Remaining`, `X-RateLimit-Reset`, and `Retry-After` headers plus standardized `httputil.ErrorResponse` (`code: "rate_limited"`) instead of plain-text `429` errors.
  5. **Fail-open resilience (`REL1`) & health-probe exclusion**: Transient Redis errors log via `slog.Warn` and fail open (or fall back to in-memory limiting when `rdb == nil`), and `/healthz` / `/readyz` routes are never wrapped by `Limiter`.

## Imports
- `context`
- `fmt`
- `log/slog`
- `net`
- `net/http`
- `strconv`
- `strings`
- `sync`
- `time`
- `github.com/redis/go-redis/v9`
- `github.com/nustverse/nustverse/services/pkg/config`
- `github.com/nustverse/nustverse/services/pkg/httputil`

## Exports
```go
package middleware

type Policy struct {
	Name       string
	Limit      int
	Window     time.Duration
	KeyByActor bool // true -> "actor:<user_id>" when authenticated, else "ip:<client_ip>"
}

type LimiterOption func(*Limiter)

type Limiter struct {
	rdb        *redis.Client
	keyPrefix  string
	defaultRPM int
	trustProxy bool
	logger     *slog.Logger
	fallback   *memoryBucketStore
}

func WithTrustProxy(trust bool) LimiterOption
func NewLimiter(rdb *redis.Client, cfg config.RedisConfig, logger *slog.Logger, opts ...LimiterOption) *Limiter

func RealIP(trustProxy bool) func(http.Handler) http.Handler
func ClientIP(r *http.Request, trustProxy bool) string

func (l *Limiter) Middleware(policy Policy) func(http.Handler) http.Handler
func (l *Limiter) IPPolicy(name string, limit int, window time.Duration) func(http.Handler) http.Handler
func (l *Limiter) DefaultIPPolicy() func(http.Handler) http.Handler
func (l *Limiter) SearchIPPolicy() func(http.Handler) http.Handler
func (l *Limiter) ActorOrIPPolicy(name string, limit int, window time.Duration) func(http.Handler) http.Handler

// Standalone in-memory limiter for local dev/tests without Redis or Kong.
func InMemoryRateLimit(requests int, window time.Duration) func(http.Handler) http.Handler
```

Internal helpers & package-local types:
```go
type clientIPContextKey struct{}

type rateDecision struct {
	Allowed    bool
	Remaining  int64
	ResetEpoch int64
	RetryAfter int64
}

type memoryBucketStore struct {
	mu      sync.Mutex
	buckets map[string]memoryBucket
}

const redisWindowLua = `...` // atomic INCR + PEXPIRE on first hit + PTTL

func (l *Limiter) resolveKey(r *http.Request, policy Policy) string
func (l *Limiter) checkRedis(ctx context.Context, redisKey string, limit int, window time.Duration) (rateDecision, error)
func extractForwardedIP(r *http.Request) string
func parseRemoteHost(remoteAddr string) string
func writeRateLimited(w http.ResponseWriter, r *http.Request, limit int, dec rateDecision)
```

## Connections to Other Files
- Configured via `config.RedisConfig` (`KeyPrefix`, `RateLimitRPM`) from `services/pkg/config/config.go` and `ServerConfig.TrustProxy` (`TRUST_PROXY`).
- Uses `github.com/redis/go-redis/v9` declared in `services/pkg/go.mod`, connected to the Redis instance specified in `infra/redis/redis.conf` (locally) or Azure Cache for Redis (AKS).
- Instantiated at startup (`middleware.NewLimiter`) in:
  - `services/identity-catalogue/cmd/server/main.go` (`RATE_LIMIT_RPM=120`)
  - `services/resource/cmd/server/main.go` (`RATE_LIMIT_RPM=120`)
  - `services/moderation-search/cmd/server/main.go` (`RATE_LIMIT_RPM=60`)
- Mounted in HTTP Chi routers:
  - `services/identity-catalogue/internal/router/router.go` (`RealIP`, `DefaultIPPolicy`)
  - `services/resource/internal/router/router.go` (`RealIP`, `DefaultIPPolicy`, and `ActorOrIPPolicy("download_sign", 60, time.Minute)` on `POST /api/v1/resources/{id}/files/{fileId}/download-url`)
  - `services/moderation-search/internal/router/router.go` (`RealIP`, `DefaultIPPolicy`, and `SearchIPPolicy()` on `GET /api/v1/search`)
- Reads `ActorFromContext(r.Context())` from sibling `services/pkg/middleware/auth.go` when `Policy.KeyByActor == true`.
- Emits standardized `429` JSON errors via `httputil.WriteError` (`services/pkg/httputil/response.go`), parsed by `frontend/src/lib/api/client.ts` (`ApiError.isRateLimited`, `retryAfterSeconds`).
- Mirrors edge policies in `infra/kong/plugins/rate-limiting.yml`.

## Endpoints / Logic Owned
*(Middleware package — exposes no HTTP routes directly.)*
- **Trusted Client IP Extraction (`RealIP`, `ClientIP`)**:
  - `ClientIP(r, trustProxy)`:
    1. If `RealIP` middleware already stored a normalized IP in `r.Context()`, returns it directly.
    2. When `trustProxy == true`: prefers valid IP in `X-Real-IP`, then walks `X-Forwarded-For` (right-to-left or first valid client IP set by Kong) parsed with `net.ParseIP`.
    3. Falls back to `net.SplitHostPort(r.RemoteAddr)` (or raw `r.RemoteAddr`).
  - `RealIP(trustProxy)`: resolves IP once per request, attaches it to `r.Context()`, and normalizes `r.RemoteAddr` so downstream logging (`AccessLog`) and rate limiters see the authentic client IP.
- **Policy Factories**:
  - `DefaultIPPolicy()`: `{ Name: "default", Limit: l.defaultRPM, Window: time.Minute, KeyByActor: false }` (`defaultRPM` clamped `>= 1`, default `120`, or `60` on `moderation-search`).
  - `SearchIPPolicy()`: `{ Name: "search", Limit: minPositive(l.defaultRPM, 60), Window: time.Minute, KeyByActor: false }` (`SEC4` `60 req/min/IP` even if global `RATE_LIMIT_RPM` is higher).
  - `IPPolicy(name, limit, window)`: custom fixed-window IP policy.
  - `ActorOrIPPolicy(name, limit, window)`: keys authenticated requests by `"actor:" + actor.UserID.String()` (or `"ip:" + clientIP` if unauthenticated) so students sharing campus NUST NAT IPs do not exhaust each other's presigned download limits (`RES2`).
- **Atomic Redis Fixed-Window Enforcement (`Middleware`, `checkRedis`)**:
  - Computes fixed window bucket `bucket := time.Now().UTC().Unix() / int64(window.Seconds())`.
  - Key format (`infra/redis/redis.conf.md`): `${keyPrefix}:rl:${policy.Name}:${subjectKey}:${bucket}`.
  - Executes single-roundtrip Lua script (`INCR` + conditional `PEXPIRE` when `count == 1` + `PTTL`) bounded by a short `500ms` context timeout (`context.WithTimeout`), preventing immortal keys on process crashes.
  - Sets standard response headers on **every** checked response:
    - `X-RateLimit-Limit: <limit>`
    - `X-RateLimit-Remaining: <max(0, limit - count)>`
    - `X-RateLimit-Reset: <windowResetUnix>`
  - When `count > limit`: sets `Retry-After: <seconds>` and calls `httputil.WriteError(w, r, http.StatusTooManyRequests, "rate_limited", "Too many requests. Please try again later.")`.
- **Fallback Behavior (`InMemoryRateLimit`, `rdb == nil`)**:
  - `InMemoryRateLimit(requests, window)` uses a mutex-protected fixed-window map with periodic expired-entry pruning (capped map size to prevent memory DoS) when `rdb == nil` in isolated local dev/tests.

## DB Tables & Columns Touched
- **PostgreSQL**: None (daily upload quota of `15` new resources/day lives separately in `public.upload_daily_usage` and `public.platform_settings` via `app_private.submit_resource`).
- **Redis**: Ephemeral keys `${REDIS_KEY_PREFIX}:rl:<policy>:<subject>:<bucket>` with TTL `<= window`.

## Error Handling
- **Fail-Open on Redis Outage (`REL1`)**: If `l.rdb.Eval` times out (`> 500ms`) or returns a Redis connection error, `Middleware` logs `l.logger.Warn("rate limit redis check failed; allowing request", "policy", policy.Name, "error", err)` (without logging secrets) and allows the request through rather than causing a `500` outage across all API endpoints.
- **Invalid Policy Args**: Non-positive `limit` or `window <= 0` defaults safely or passes through with a startup warning instead of dividing by zero.
- **Bypassed Routes**: `/healthz` and `/readyz` are mounted outside `Limiter` in `router.go` so Docker/AKS health probes never receive `429`.

## Config / Env Vars
- Consumes via `config.RedisConfig` (`services/pkg/config/config.go`) and `config.ServerConfig`:
  - `REDIS_ADDR`, `REDIS_PASSWORD`, `REDIS_DB`, `REDIS_TLS`
  - `REDIS_KEY_PREFIX` (default `"nustverse"`)
  - `RATE_LIMIT_RPM` (default `120` for `identity-catalogue`/`resource`; `60` for `moderation-search` search per `SEC4`)
  - `TRUST_PROXY` (`true` behind Kong Gateway so `X-Real-IP` / `X-Forwarded-For` are honored; `false` when exposed directly).

## Test Notes
- Unit tests (`ratelimit_test.go` using `httptest` and a mock/miniredis server):
  - `RealIP(false)` ignores spoofed `X-Forwarded-For: 1.2.3.4` and uses `r.RemoteAddr`, whereas `RealIP(true)` extracts `X-Real-IP` / `X-Forwarded-For`.
  - `SearchIPPolicy` allows `60` requests within 1 minute from the same IP with `X-RateLimit-Remaining` decrementing, and returns `429` JSON `ErrorResponse` (`code == "rate_limited"`) with `Retry-After` on request `#61`.
  - `ActorOrIPPolicy("download_sign", 60, time.Minute)` isolates two different authenticated `Actor.UserID`s sharing the same campus NAT IP (`r.RemoteAddr`).
  - When Redis returns a connection error, `Middleware` fails open (`200 OK`) and logs a warning without failing the request (`REL1`).
  - `InMemoryRateLimit` enforces limits when `rdb == nil` and evicts expired buckets across windows.
