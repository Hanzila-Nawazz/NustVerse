# `services/pkg/middleware/auth.go`

## Purpose
Provides defense-in-depth Supabase JWT verification (`JWKS` `RS256`/`ES256` + local `HS256` fallback), PostgreSQL + Redis-cached `Actor` hydration (`auth.users`, `public.profiles`, `public.user_roles`), tiered Chi/HTTP authorization middlewares (`Authenticate`, `RequireCompleteProfile`, `RequireRole`, `RequireAnyRole`, `RequireAuthHookSecret`), and Redis actor-cache invalidation (`InvalidateActorCache`) for all NustVerse Go HTTP microservices (`AUTH1-5`, `PROF1`, `MOD1`, `ADM2`, `SEC2`, `SEC3`, `SEC6`, `20261125000200`).

**Architectural & Contradiction Reconciliation**:
- **Consolidates `services/pkg/auth/jwt.go` into `services/pkg/middleware/auth.go`** (`services/pkg/go.mod.md`, `blueprint/CHECKLIST.md`).
- **Fixes 6 contradictions from the earlier thin stub**:
  1. **Canonical `Verifier` + `Actor` model (NOT bare `Authenticate(jwtSecret string)` & `UserIDFromContext`)**: Replaces `Authenticate(jwtSecret)` / `UserIDFromContext` / `ClaimsFromContext` with `NewVerifier(ctx, cfg.Auth, pool, rdb, logger)`, `Authenticate(v *Verifier)`, `ActorFromContext(ctx)`, `ContextWithActor(ctx, actor)`, and `Actor` struct (`UserID`, `Email`, `EmailVerified`, `HasProfile`, `IsSuspended`, `ProgrammeID`, `AdmissionYear`, `Roles`, plus `IsActiveStudent()`, `HasRole(role)`, `HasAnyRole(roles...)`).
  2. **Supports Supabase JWKS (`RS256`/`ES256`) AND local `HS256` (`SUPABASE_JWT_SECRET`)**: Production hosted Supabase Auth issues asymmetric JWTs verified via cached JWKS (`SUPABASE_JWKS_URL`, `JWKS_CACHE_TTL`), while local Supabase dev may use `HS256` (`SUPABASE_JWT_SECRET`); validates `iss` (`SUPABASE_JWT_ISSUER`), `aud` (`SUPABASE_JWT_AUDIENCE`), `exp`, and `sub` UUID.
  3. **Authoritative DB + short-TTL Redis actor status (`auth:actor:{userID}`)**: Because `public.profiles`, `public.user_roles`, and `auth.users.email_confirmed_at` are closed to application roles and change independently of JWT expiry (onboarding, suspensions, role grants/revocations), `Verifier` loads authoritative state from PostgreSQL (cached briefly in Redis for `STATUS_CACHE_TTL`, e.g. `15s`, and explicitly invalidated via `InvalidateActorCache`).
  4. **Explicit `RequireCompleteProfile` middleware (`AUTH4`, `PROF1`, `PROJECT_CONTEXT.md`)**: Separates `Authenticate` (which allows pre-onboarding `/api/v1/me/profile` and suspended-account `/api/v1/me/support-requests` appeals) from `RequireCompleteProfile` (which emits `403 email_not_verified`, `403 account_suspended`, or `403 profile_incomplete` matching `frontend/src/lib/api/client.ts` `ApiError` flags).
  5. **Router RBAC helpers & internal auth-hook secret guard**: Adds `RequireRole(role)`, `RequireAnyRole(roles...)` (using canonical lowercase role codes `'student' | 'moderator' | 'administrator'` from `public.roles`), and `RequireAuthHookSecret(secret)` (constant-time `subtle.ConstantTimeCompare` check for `POST /internal/auth/hooks/before-user-created`).
  6. **Standardized JSON errors & `log/slog` (`httputil/response.go.md`, `logging.go.md`)**: Uses `httputil.WriteError` / `httputil.WriteAppError` (`code: "unauthorized" | "email_not_verified" | "account_suspended" | "profile_incomplete" | "forbidden"`) instead of deprecated `pkg/response` or `zap`.

## Imports
- `context`
- `crypto/ecdsa`
- `crypto/elliptic`
- `crypto/rsa`
- `crypto/subtle`
- `encoding/base64`
- `encoding/json`
- `errors`
- `fmt`
- `log/slog`
- `math/big`
- `net/http`
- `slices`
- `strings`
- `sync`
- `time`
- `github.com/golang-jwt/jwt/v5`
- `github.com/google/uuid`
- `github.com/jackc/pgx/v5`
- `github.com/redis/go-redis/v9`
- `github.com/nustverse/nustverse/services/pkg/config`
- `github.com/nustverse/nustverse/services/pkg/db`
- `github.com/nustverse/nustverse/services/pkg/httputil`

## Exports
```go
package middleware

type Actor struct {
	UserID        uuid.UUID  `json:"user_id"`
	Email         string     `json:"email"`
	EmailVerified bool       `json:"email_verified"`
	HasProfile    bool       `json:"has_profile"`
	IsSuspended   bool       `json:"is_suspended"`
	ProgrammeID   *uuid.UUID `json:"programme_id,omitempty"`
	AdmissionYear *int16     `json:"admission_year,omitempty"`
	Roles         []string   `json:"roles"`
}

func (a Actor) IsActiveStudent() bool
func (a Actor) HasRole(role string) bool
func (a Actor) HasAnyRole(roles ...string) bool

type Verifier struct {
	// cfg config.AuthConfig, pool *db.Pool, rdb *redis.Client, httpClient *http.Client,
	// jwksMu sync.RWMutex, jwksKeys map[string]any, jwksExpiresAt time.Time, logger *slog.Logger
}

func NewVerifier(ctx context.Context, cfg config.AuthConfig, pool *db.Pool, rdb *redis.Client, logger *slog.Logger) (*Verifier, error)
func (v *Verifier) Close()
func (v *Verifier) VerifyRequest(ctx context.Context, authHeader string) (Actor, error)

func Authenticate(v *Verifier) func(http.Handler) http.Handler
func RequireCompleteProfile(next http.Handler) http.Handler
func RequireRole(role string) func(http.Handler) http.Handler
func RequireAnyRole(roles ...string) func(http.Handler) http.Handler
func RequireAuthHookSecret(secret string) func(http.Handler) http.Handler

func ContextWithActor(ctx context.Context, actor Actor) context.Context
func ActorFromContext(ctx context.Context) (Actor, bool)
func InvalidateActorCache(ctx context.Context, rdb *redis.Client, userID uuid.UUID) error
```

Internal helpers:
```go
type actorContextKey struct{}

type jwksDocument struct { Keys []jwkEntry `json:"keys"` }
type jwkEntry struct { Kty, Kid, Alg, Use, N, E, Crv, X, Y string }

func actorCacheKey(userID uuid.UUID) string
func extractBearerToken(header string) (string, bool)
func (v *Verifier) parseAndVerifyJWT(ctx context.Context, tokenString string) (uuid.UUID, string, bool, error)
func (v *Verifier) keyForToken(ctx context.Context, token *jwt.Token) (any, error)
func (v *Verifier) refreshJWKS(ctx context.Context) error
func (v *Verifier) loadActor(ctx context.Context, userID uuid.UUID, jwtEmail string, jwtEmailVerified bool) (Actor, error)
func (v *Verifier) loadActorFromDB(ctx context.Context, userID uuid.UUID) (Actor, error)
```

## Connections to Other Files
- Configured by `config.AuthConfig` (`services/pkg/config/config.go`).
- Uses `db.Pool` (`WithReadTx`, `MapPGError`) from `services/pkg/db/postgres.go`.
- Uses `httputil.WriteError` / `httputil.WriteAppError` from `services/pkg/httputil/response.go`.
- Instantiated in `cmd/server/main.go` and closed on shutdown (`verifier.Close()`) across `identity-catalogue`, `resource`, and `moderation-search`.
- Mounted in `internal/router/router.go` across all 3 HTTP services (`Authenticate`, `RequireCompleteProfile`, `RequireRole`, `RequireAnyRole`, `RequireAuthHookSecret`).
- Consumed via `ActorFromContext` by `services/pkg/middleware/logging.go` (`actor_id` access log), `services/pkg/middleware/ratelimit.go` (`ActorOrIPPolicy`), and every HTTP handler + service layer.
- `InvalidateActorCache` is called by `ProfileService` (`UpsertMe`, `ChangeOwnBatch`) and `AdminService` (`GrantUserRole`, `RevokeUserRole`, `SuspendUser`, `UnsuspendUser`, `ReviewSupportRequest`).
- Error codes (`"unauthorized"`, `"email_not_verified"`, `"account_suspended"`, `"profile_incomplete"`, `"forbidden"`) match `frontend/src/lib/api/client.ts` (`ApiError` getters).

## Endpoints / Logic Owned
*(Shared middleware package — exposes no HTTP routes directly.)*
- **`NewVerifier`**:
  - Validates that at least `cfg.JWKSURL != ""` or `cfg.JWTSecret != ""` is configured.
  - When `cfg.JWKSURL != ""`, performs an initial `refreshJWKS(ctx)` at startup so malformed/unreachable JWKS endpoints fail fast (`cmd/server/main.go`).
- **`Authenticate(v *Verifier)`**:
  1. Extracts `Bearer <token>` from `Authorization` header; missing/malformed -> `401 unauthorized`.
  2. Verifies JWT signature (`RS256` / `ES256` via cached JWKS with single retry on unknown `kid`, or `HS256` with `cfg.JWTSecret` when allowed), `exp`, optional `iss` (`cfg.Issuer`), and `aud` (`cfg.Audience`), and parses `sub` as `uuid.UUID`.
  3. Checks Redis key `auth:actor:<userID>` (skipping cache on Redis error — fail-safe to DB).
  4. On cache miss, executes a `WithReadTx` query joining `auth.users u` (`email`, `email_confirmed_at IS NOT NULL`), `LEFT JOIN public.profiles p`, and `ARRAY` of `public.user_roles.role_code` (`WHERE u.id = $1`). If `u.id` is not found in `auth.users`, returns `401 unauthorized`.
  5. Writes marshaled `Actor` to Redis with TTL `cfg.StatusCacheTTL` (default `15s`), stores `Actor` in `r.Context()`, and calls `next`.
- **`RequireCompleteProfile`**:
  - Reads `ActorFromContext(r.Context())` (`401` if absent).
  - If `!actor.EmailVerified` -> `403` `code: "email_not_verified"`, `"Verify your official NUST email address before continuing"`.
  - If `actor.IsSuspended` -> `403` `code: "account_suspended"`, `"Your account is suspended. Submit a support appeal to request review."`.
  - If `!actor.HasProfile || actor.ProgrammeID == nil || actor.AdmissionYear == nil` -> `403` `code: "profile_incomplete"`, `"Complete your academic profile before accessing NustVerse resources"`.
- **`RequireRole(role)` / `RequireAnyRole(roles...)`**:
  - Requires `actor.IsActiveStudent()` (`IsComplete` + verified + not suspended) and `actor.HasAnyRole(roles...)`; otherwise writes `403` `code: "forbidden"`.
- **`RequireAuthHookSecret(secret)`**:
  - Reads `X-Supabase-Hook-Secret` (or `Authorization: Bearer <secret>`), compares using `subtle.ConstantTimeCompare` (`401 unauthorized` on mismatch).
- **`Actor.IsActiveStudent()` & `Actor.HasRole(role)`**:
  - Mirrors `app_private.is_active_student` and `app_private.has_role` (`20261125000200`): suspended or unverified users return `false` even if `user_roles` contains `'moderator'` or `'administrator'`.
- **`InvalidateActorCache`**:
  - Nil-safe on `rdb`; deletes `auth:actor:<userID>` from Redis.

## DB Tables & Columns Touched
- Reads `auth.users` (`id`, `email`, `email_confirmed_at`).
- Reads `public.profiles` (`id`, `programme_id`, `admission_year`, `suspended_at`).
- Reads `public.user_roles` (`user_id`, `role_code`).
- Redis keys: `auth:actor:{userID}` (`TTL = STATUS_CACHE_TTL`, default `15s`).

## Error Handling
- Expired, tampered, wrong-alg (`alg: "none"`), wrong-issuer/audience, or missing JWTs always return `401 unauthorized` without leaking signature/key internals (`SEC6`).
- Redis read/write errors log at `Warn` level and fall back directly to PostgreSQL so a Redis hiccup never locks out verified users (`REL1`).
- PostgreSQL query errors during actor hydration return `503 service_unavailable` (`httputil.WriteAppError`), never accidentally elevating privileges.

## Config / Env Vars
- Consumes `config.AuthConfig`:
  - `SUPABASE_JWKS_URL` (or derived from `SUPABASE_URL`), `SUPABASE_JWT_ISSUER`, `SUPABASE_JWT_AUDIENCE`, `SUPABASE_JWT_SECRET` (local HS256 fallback), `SUPABASE_AUTH_HOOK_SECRET`
  - `JWKS_CACHE_TTL` (default `15m`), `STATUS_CACHE_TTL` (default `15s`).

## Test Notes
- Unit tests (`auth_test.go` using `httptest`, `httptest.NewServer` mock JWKS, and miniredis):
  - Rejects missing `Authorization`, `alg: "none"`, expired tokens, wrong `iss`/`aud`, and invalid `sub` UUID with `401`.
  - Verifies both `ES256`/`RS256` JWKS-signed tokens (including key rotation refresh on unknown `kid`) and local `HS256` tokens.
  - `RequireCompleteProfile` returns exact codes: `403 email_not_verified`, `403 account_suspended`, and `403 profile_incomplete`.
  - `Actor.HasRole("administrator")` returns `false` when `IsSuspended == true` (mirrors `app_private.has_role`).
  - `RequireAuthHookSecret` uses constant-time comparison and rejects empty/wrong secrets with `401`.
  - `InvalidateActorCache` evicts `auth:actor:{userID}` so subsequent requests observe updated suspension/roles immediately.
