# `services/pkg/errors/errors.go`

## Purpose
Legacy/compatibility domain error package in `services/pkg/errors`, superseded by the canonical `db.AppError` and `db.MapPGError` types in `services/pkg/db/postgres.go` and serialized via `httputil.WriteAppError` in `services/pkg/httputil/response.go` (`SEC6`, `MNT1`).


## Imports
- `net/http`
- `strings`
- `github.com/nustverse/nustverse/services/pkg/db`

## Exports
If kept as a thin compatibility shim over `services/pkg/db/postgres.go` during migration:
```go
package errors

// Type alias so *errors.AppError is identical to *db.AppError in httputil.WriteAppError.
type AppError = db.AppError

func New(httpStatus int, code, message string, cause error) *AppError
func NotFound(entity string) *AppError
func Unauthorized(msg string) *AppError
func Forbidden(msg string) *AppError
func Conflict(msg string) *AppError
func BadRequest(msg string) *AppError
func UnprocessableEntity(msg string) *AppError
func RateLimited(msg string) *AppError
func QuotaExceeded(msg string) *AppError
func ServiceUnavailable(cause error) *AppError
func Internal(cause error) *AppError
```

Canonical `AppError` struct owned by `services/pkg/db/postgres.go`:
```go
type AppError struct {
	HTTPStatus int
	Code       string
	Message    string
	Retryable  bool
	Cause      error
}
```

## Connections to Other Files
- **Aliases and delegates to**: `services/pkg/db/postgres.go` (`db.AppError`, `db.MapPGError`).
- **Consumed for HTTP rendering by**: `services/pkg/httputil/response.go` (`httputil.WriteAppError`, `httputil.WriteValidationError`, `httputil.WriteError`).
- **Matched on the frontend by**: `frontend/src/lib/api/client.ts` (`ApiError` getters `isUnauthorized`, `isEmailNotVerified`, `isAccountSuspended`, `isProfileIncomplete`, `isForbidden`, `isRateLimited`).
- **Can be imported by**: service/repository layers across `services/identity-catalogue`, `services/resource`, and `services/moderation-search` (though new code should construct `&db.AppError{...}` directly).

## Endpoints / Logic Owned
*(Shared error library ; exposes no HTTP routes directly.)*
- **Canonical Error Constructor Mapping**:

| Constructor | `HTTPStatus` | `Code` | `Retryable` | Notes |
|---|---|---|---|---|
| `NotFound(entity)` | `404` | `"not_found"` | `false` | `Message: fmt.Sprintf("%s not found", entity)` (safe fallback `"Resource not found"`) |
| `Unauthorized(msg)` | `401` | `"unauthorized"` | `false` | Missing, expired, or invalid Supabase JWT |
| `Forbidden(msg)` | `403` | `"forbidden"` | `false` | Role/scope/ownership denial (specific auth gates use `"email_not_verified"`, `"account_suspended"`, `"profile_incomplete"`) |
| `Conflict(msg)` | `409` | `"conflict"` | `false` | Duplicate submission/report/domain or invalid state transition |
| `BadRequest(msg)` | `400` | `"validation_error"` | `false` | Malformed UUID path/query param or invalid query syntax |
| `UnprocessableEntity(msg)` | `422` | `"validation_error"` | `false` | Semantic validation failure (e.g., blank reason, >5 tags) |
| `RateLimited(msg)` | `429` | `"rate_limited"` | `true` | Edge/Redis IP or actor rate limit (`SEC4`) |
| `QuotaExceeded(msg)` | `429` | `"quota_exceeded"` | `false` | Daily 15-resource upload limit reached (`UPL8`) |
| `ServiceUnavailable(cause)` | `503` | `"service_unavailable"` | `true` | Transient DB serialization/deadlock (`40001`/`40P01`) or draining |
| `Internal(cause)` | `500` | `"internal_error"` | `false` | Safe public message `"An internal error occurred"`; `Cause` logged internally only (`SEC6`) |

## DB Tables & Columns Touched
- None directly; `db.MapPGError` in `services/pkg/db/postgres.go` maps PostgreSQL SQLSTATE codes (`P0002`, `42501`, `23505`, `23514`, `23503`, `22P02`, `P0001`, `40001`, `40P01`) into `*db.AppError`.

## Error Handling
- `Cause` is returned by `(*db.AppError).Unwrap()` for Go `errors.Is`/`errors.As` inspection and internal `slog` logging, and MUST NEVER be serialized in JSON responses (`httputil.ErrorBody` contains only `code`, `message`, `request_id`, `details`; `SEC6`).
- Passing `msg == ""` to constructors supplies safe non-empty default messages so error envelopes never emit empty strings.

## Config / Env Vars
- None.

## Test Notes
- Unit tests (`errors_test.go`):
  - Verify `type AppError = db.AppError` satisfies `errors.As(err, &dbAppErr)` inside `httputil.WriteAppError`.
  - Verify `Internal(errors.New("pq: password authentication failed"))` returns `HTTPStatus == 500`, `Code == "internal_error"`, and `httputil.WriteAppError` omits the cause string from the HTTP response body (`SEC6`, `SEC8`).
  - Verify all constructors populate canonical lowercase `Code` values matching `frontend/src/lib/api/client.ts`.
