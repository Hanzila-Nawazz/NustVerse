# `services/pkg/auth/jwt.go`

## Purpose
Legacy/split JWT parsing and claims helper package in `services/pkg/auth`, consolidated into `services/pkg/middleware/auth.go` (`MNT1`, `SEC2`, `SEC3`, `SEC6`, `services/pkg/go.mod.md`). Defines Supabase Auth JWT claim structures, strict algorithm allowlisting (`RS256`/`ES256` JWKS + local `HS256`), `iss`/`aud`/`exp`/`sub` validation, and sentinel `401` errors.

**Architectural & Contradiction Reconciliation**:
- **Consolidation with `services/pkg/middleware/auth.go` (`services/pkg/go.mod.md`, `blueprint/CHECKLIST.md`)**:
  - `services/pkg/go.mod.md` consolidates `pkg/auth/jwt.go` into `services/pkg/middleware/auth.go` (`middleware.Verifier`, `middleware.Authenticate`, `middleware.Actor`), which also handles JWKS caching and PostgreSQL + Redis actor hydration.
  - **Recommended resolution**: remove `services/pkg/auth/jwt.go` once all callers use `middleware.NewVerifier` directly, OR retain `pkg/auth` strictly as a pure stateless JWT-parsing helper imported by `middleware/auth.go` with the corrected claims, JWKS/HS256 support, and `*db.AppError` compatibility below.
- **Fixes 5 contradictions from the earlier thin stub**:
  1. **Supports asymmetric JWKS (`RS256`/`ES256`) alongside local `HS256` (`SEC3`, `cmd/server/main.go.md`)**: Hosted Supabase Auth signs JWTs with asymmetric `ES256`/`RS256` keys published at `SUPABASE_JWKS_URL`, whereas local Supabase CLI may use `HS256` (`SUPABASE_JWT_SECRET`). Restricting strictly to `HS256` would reject production Supabase tokens.
  2. **Validates `iss` and `aud` and exposes `email_confirmed_at` / `session_id` / `aal` / `user_metadata` (`AUTH3`)**: Earlier `Claims` lacked `Issuer`/`Audience` verification options (`WithIssuer`, `WithAudience`), `SessionID`, and Supabase `email_confirmed_at` metadata.
  3. **Uses `config.AuthConfig` (NOT `config.Base.JWTSecret`)**: `services/pkg/config/config.go` provides `AuthConfig` (`JWKSURL`, `Issuer`, `Audience`, `JWTSecret`, `JWKSCacheTTL`, `StatusCacheTTL`) instead of the removed `Base.JWTSecret`.
  4. **Does NOT trust JWT `role` (`"authenticated"`) for application RBAC (`SEC2`)**: Application roles (`'student' | 'moderator' | 'administrator'`) come exclusively from `public.user_roles` hydrated into `middleware.Actor`, never from the Supabase JWT `role` claim.
  5. **Maps errors to `*db.AppError` (`401 unauthorized`)**: Provides `ToAppError(err error) *db.AppError` compatible with `httputil.WriteAppError` (`services/pkg/httputil/response.go`).

## Imports
- `context`
- `errors`
- `net/http`
- `strings`
- `github.com/golang-jwt/jwt/v5`
- `github.com/google/uuid`
- `github.com/nustverse/nustverse/services/pkg/db`

## Exports
*(Pure stateless JWT helper if retained alongside `services/pkg/middleware/auth.go`; do not duplicate JWKS network state across both packages.)*

```go
package auth

type Claims struct {
	jwt.RegisteredClaims
	Sub              string         `json:"sub"`
	Email            string         `json:"email"`
	Role             string         `json:"role"` // Supabase role ("authenticated" | "anon"), NOT NustVerse RBAC role
	SessionID        string         `json:"session_id,omitempty"`
	AAL              string         `json:"aal,omitempty"`
	EmailConfirmedAt string         `json:"email_confirmed_at,omitempty"`
	AppMetadata      map[string]any `json:"app_metadata,omitempty"`
	UserMetadata     map[string]any `json:"user_metadata,omitempty"`
}

type ParseOptions struct {
	KeyFunc  jwt.Keyfunc // resolves RS256/ES256 JWKS public key or HS256 secret
	Issuer   string      // optional expected iss (SUPABASE_JWT_ISSUER)
	Audience string      // optional expected aud (SUPABASE_JWT_AUDIENCE, e.g. "authenticated")
}

var (
	ErrMissingToken     = errors.New("missing bearer token")
	ErrTokenExpired     = errors.New("token expired")
	ErrInvalidClaims    = errors.New("invalid token claims")
	ErrInvalidSignature = errors.New("invalid token signature")
)

func Parse(tokenString string, secret string) (*Claims, error)
func ParseWithOptions(tokenString string, opts ParseOptions) (*Claims, error)
func MustUserID(claims *Claims) (uuid.UUID, error)
func ToAppError(err error) *db.AppError
```

## Connections to Other Files
- **Canonical target of consolidation**: `services/pkg/middleware/auth.go` (`Verifier`, `Authenticate`, `Actor`).
- Consumes `*db.AppError` from `services/pkg/db/postgres.go` for standardized `401 unauthorized` HTTP responses via `services/pkg/httputil/response.go`.
- Configured via `config.AuthConfig` (`services/pkg/config/config.go`).
- Complements Kong edge JWT verification (`infra/kong/plugins/jwt.yml`) as defense-in-depth inside each Go microservice (`SEC2`).

## Endpoints / Logic Owned
*(Shared library package — exposes no HTTP routes directly.)*
- **`Parse(tokenString, secret)`**:
  - Convenience wrapper for local/unit HS256 verification calling `ParseWithOptions` with `jwt.WithValidMethods([]string{"HS256"})` and HMAC key lookup against `secret`.
- **`ParseWithOptions(tokenString, opts)`**:
  1. Trims whitespace and strips case-insensitive `Bearer ` prefix; returns `ErrMissingToken` if empty.
  2. Parses with `jwt.ParseWithClaims(raw, &Claims{}, opts.KeyFunc, ...)`, restricting valid algorithms to `{"ES256", "RS256", "HS256"}` (explicitly rejecting `"none"` and symmetric-confusion attacks).
  3. Enforces `jwt.WithExpirationRequired()` (`exp` required), plus `jwt.WithIssuer(opts.Issuer)` and `jwt.WithAudience(opts.Audience)` when configured.
  4. Maps `jwt.ErrTokenExpired` -> `ErrTokenExpired`, `jwt.ErrTokenSignatureInvalid` -> `ErrInvalidSignature`, and malformed/invalid claims -> `ErrInvalidClaims`.
  5. Validates `MustUserID(claims)` (`claims.Subject` or `claims.Sub` parses as non-nil `uuid.UUID`).
- **`MustUserID(claims)`**:
  - Rejects `nil` claims, `uuid.Nil`, or malformed UUID strings with `ErrInvalidClaims`.
- **`ToAppError(err)`**:
  - Converts all sentinel JWT failures into `&db.AppError{HTTPStatus: http.StatusUnauthorized, Code: "unauthorized", Message: safeMessage, Cause: err}` (never returning raw cryptographic verification errors to clients; `SEC6`).

## DB Tables & Columns Touched
- None (stateless token verification only; DB user/profile/role lookup occurs in `services/pkg/middleware/auth.go` against `auth.users`, `public.profiles`, and `public.user_roles`).

## Error Handling
| Sentinel / Error | HTTP Status | `AppError.Code` | Public Message |
|---|---|---|---|
| `ErrMissingToken` | `401` | `"unauthorized"` | `"Authentication required"` |
| `ErrTokenExpired` | `401` | `"unauthorized"` | `"Session has expired"` |
| `ErrInvalidSignature` | `401` | `"unauthorized"` | `"Invalid authentication token"` |
| `ErrInvalidClaims` | `401` | `"unauthorized"` | `"Invalid authentication token"` |

- Never logs raw bearer tokens or `SUPABASE_JWT_SECRET` (`SEC7`, `SEC8`).

## Config / Env Vars
- Consumes values supplied from `config.AuthConfig` (`services/pkg/config/config.go`):
  - `SUPABASE_JWT_SECRET` (HS256 local dev)
  - `SUPABASE_JWKS_URL` (ES256/RS256 production JWKS via `middleware.Verifier`)
  - `SUPABASE_JWT_ISSUER`, `SUPABASE_JWT_AUDIENCE`

## Test Notes
- Unit tests (`jwt_test.go`):
  - Accepts valid `HS256` token and valid `ES256`/`RS256` token via `ParseWithOptions` and extracts `MustUserID` cleanly.
  - Rejects `alg: "none"`, `RS256` token when `Parse(..., hsSecret)` is called (algorithm confusion protection), expired `exp` (`ErrTokenExpired`), missing `exp`, wrong `iss`/`aud`, and `sub: "not-a-uuid"` (`ErrInvalidClaims`).
  - `ToAppError` maps every sentinel error to `HTTPStatus == 401` and `Code == "unauthorized"` without exposing secret or signature internals.
