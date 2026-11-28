# `services/pkg/httputil/response.go`

## Purpose
Centralizes HTTP JSON serialization, standardized error responses, strict request body decoding, path/query parameter parsing, and `db.AppError` / PostgreSQL error translation across all NustVerse Go HTTP microservices (`identity-catalogue`, `resource`, `moderation-search`) (`SEC6`, `PER4`, `SRCH7`, `MNT1`). Holds request ID context helpers so `pkg/middleware`, `pkg/telemetry`, and domain handlers share correlation IDs without circular package imports.

**Architectural & Contradiction Reconciliation**:
- **Canonical HTTP response package (supersedes `services/pkg/response/response.go`)**: Earlier thin drafts placed an `{ "data": ..., "meta": ... }` wrapper at `services/pkg/response/response.go` using `zap`. Across all reviewed Go handlers and `frontend/src/lib/api/types.ts` / `client.ts`, **`services/pkg/httputil/response.go` (`package httputil`)** is canonical:
  - Single-resource endpoints serialize DTOs directly (no `{ "data": ... }` wrapper).
  - Non-paginated lists use `ItemsResponse[T]{ Items: []T }` (`{ "items": [...] }`).
  - Paginated lists use `ListResponse[T]{ Items: []T, Page: PageMeta }` (`{ "items": [...], "pagination": { "page", "per_page", "total"?, "has_more" } }`).
  - Errors use `ErrorResponse{ Error: ErrorBody{ Code, Message, RequestID, Details } }` (`{ "error": { "code", "message", "request_id"?, "details"? } }`).
- **One-way dependency hygiene (`services/pkg/go.mod`)**: `httputil` imports `services/pkg/db` and standard library `log/slog` only (never `services/pkg/middleware`), preventing import cycles when `middleware` calls `httputil.ContextWithRequestID` and `httputil.WriteError`.

## Imports
- `bytes`
- `context`
- `encoding/json`
- `errors`
- `fmt`
- `io`
- `log/slog`
- `mime`
- `net/http`
- `strconv`
- `strings`
- `github.com/go-chi/chi/v5`
- `github.com/google/uuid`
- `github.com/nustverse/nustverse/services/pkg/db`

## Exports
```go
package httputil

type ErrorBody struct {
	Code      string            `json:"code"`
	Message   string            `json:"message"`
	RequestID string            `json:"request_id,omitempty"`
	Details   map[string]string `json:"details,omitempty"`
}

type ErrorResponse struct {
	Error ErrorBody `json:"error"`
}

type PageMeta struct {
	Page    int   `json:"page"`
	PerPage int   `json:"per_page"`
	Total   int64 `json:"total,omitempty"`
	HasMore bool  `json:"has_more"`
}

type ListResponse[T any] struct {
	Items []T      `json:"items"`
	Page  PageMeta `json:"pagination"`
}

type ItemsResponse[T any] struct {
	Items []T `json:"items"`
}

var ErrEmptyBody = errors.New("request body is empty")

func ContextWithRequestID(ctx context.Context, id string) context.Context
func RequestIDFromContext(ctx context.Context) string

func WriteJSON(w http.ResponseWriter, status int, payload any)
func WriteNoContent(w http.ResponseWriter)
func WriteError(w http.ResponseWriter, r *http.Request, status int, code, message string)
func WriteValidationError(w http.ResponseWriter, r *http.Request, details map[string]string)
func WriteAppError(w http.ResponseWriter, r *http.Request, err error)

func DecodeJSON(w http.ResponseWriter, r *http.Request, dst any, maxBytes int64) error
func ParseUUIDParam(r *http.Request, name string) (uuid.UUID, error)
func ParseOptionalUUIDQuery(r *http.Request, name string) (*uuid.UUID, error)
func ParsePagination(r *http.Request, defaultPerPage, maxPerPage int) (page int, perPage int, offset int, err error)
```

Internal helpers:
```go
type requestIDContextKey struct{}

func writeJSONBytes(w http.ResponseWriter, status int, body []byte)
```

## Connections to Other Files
- Imports `AppError` and `MapPGError` from `services/pkg/db/postgres.go`.
- Imported by shared infrastructure packages:
  - `services/pkg/middleware/auth.go` (`WriteError`, `WriteAppError`)
  - `services/pkg/middleware/ratelimit.go` (`WriteError` for `429 rate_limited`)
  - `services/pkg/middleware/logging.go` (`ContextWithRequestID`, `RequestIDFromContext`, `WriteError` in `Recoverer`)
  - `services/pkg/telemetry/health.go` (`WriteJSON` for `/healthz` and `/readyz`)
- Imported by every HTTP router and handler across:
  - `services/identity-catalogue/internal/router/router.go` and `internal/handler/*.go`
  - `services/resource/internal/router/router.go` and `internal/handler/*.go`
  - `services/moderation-search/internal/router/router.go` and `internal/handler/*.go`
- Wire format matches `ErrorResponse`, `ErrorBody`, `PageMeta`, `ListResponse<T>`, and `ItemsResponse<T>` in `frontend/src/lib/api/types.ts` and `frontend/src/lib/api/client.ts`.

## Endpoints / Logic Owned
*(Shared HTTP utility package — exposes no HTTP routes directly.)*

- **Request ID Context Helpers (`ContextWithRequestID`, `RequestIDFromContext`)**:
  - Stores and retrieves `X-Request-Id` string values safely (returns `""` when absent).
- **JSON Output (`WriteJSON`, `WriteNoContent`)**:
  - `WriteJSON`: encodes `payload` into a `bytes.Buffer` (`json.NewEncoder(&buf)` with `SetEscapeHTML(true)`) **before** calling `w.WriteHeader(status)`. If marshaling fails, logs the error via `slog.Default()` and writes `500` `{"error":{"code":"internal_error","message":"An internal error occurred"}}` rather than sending truncated JSON after committing `200 OK`. Sets `Content-Type: application/json; charset=utf-8` and `X-Content-Type-Options: nosniff`.
  - `WriteNoContent`: sets `X-Content-Type-Options: nosniff` and writes `204 No Content` with empty body.
- **Error Serialization (`WriteError`, `WriteValidationError`, `WriteAppError`)**:
  - Reads `RequestIDFromContext(r.Context())` (nil-safe if `r == nil`) into `ErrorBody.RequestID`.
  - `WriteValidationError`: returns `422 Unprocessable Entity` with `code: "validation_error"`, `"Request validation failed"`, and field-level `Details`.
  - `WriteAppError`:
    - Extracts `*db.AppError` via `errors.As`; if absent, calls `db.MapPGError(err)` as a safety net.
    - When `appErr.HTTPStatus >= 500`: logs `appErr.Cause` (with `request_id`, `status`, `code`, `method`, `path`) via `slog.Default()` and emits a sanitized client message (`"Service temporarily unavailable"` for `503`, `"An internal error occurred"` for `500`), ensuring SQL statements, constraint names, and DSNs never leak to clients (`SEC6`).
- **Strict JSON Decoding (`DecodeJSON`)**:
  - Defaults `maxBytes` to `1 << 20` (`1 MiB`) when `<= 0`, wrapping `r.Body` with `http.MaxBytesReader(w, r.Body, maxBytes)`.
  - If `r.Header.Get("Content-Type")` is non-empty, parses media type via `mime.ParseMediaType`; rejects anything other than `"application/json"` with `415 unsupported_media_type` (`*db.AppError`).
  - Returns `400 invalid_json` wrapping `ErrEmptyBody` if `r.Body == nil` or the initial `dec.Decode(dst)` returns `io.EOF` (allowing callers such as `UploadHandler.Submit` with `Idempotency-Key` header to explicitly permit empty bodies via `errors.Is(err, httputil.ErrEmptyBody)`).
  - Enables `dec.DisallowUnknownFields()` and verifies there is no trailing second JSON token (`dec.Decode(&struct{}{}) == io.EOF`).
  - Maps `*http.MaxBytesError` -> `413 payload_too_large`; syntax/type/unknown-field/trailing-token errors -> `400 invalid_json`.
- **Parameter Helpers (`ParseUUIDParam`, `ParseOptionalUUIDQuery`, `ParsePagination`)**:
  - `ParseUUIDParam`: reads `chi.URLParam(r, name)` and parses with `uuid.Parse`; returns `400 validation_error` `*db.AppError` on empty or malformed UUID.
  - `ParseOptionalUUIDQuery`: returns `(nil, nil)` when `r.URL.Query().Get(name)` is absent/whitespace, otherwise parses UUID (`400 validation_error` on invalid UUID).
  - `ParsePagination`: parses optional `page` (default `1`) and `per_page` (default `defaultPerPage`, e.g., `20` per `SRCH7`):
    - Returns `400 validation_error` `*db.AppError` if `page` or `per_page` is non-numeric or `< 1`.
    - Clamps `per_page > maxPerPage` down to `maxPerPage` (guarding `PER4` list pagination bounds against `?per_page=99999`).
    - Computes `offset = (page - 1) * perPage` (using overflow-safe bounds).

## DB Tables & Columns Touched
- None directly; translates `*db.AppError` and PostgreSQL errors propagated from repositories and `app_private.*` helpers (`services/pkg/db/postgres.go`).

## Error Handling
- `DecodeJSON`, `ParseUUIDParam`, `ParseOptionalUUIDQuery`, and `ParsePagination` all return `*db.AppError` so handlers pass errors directly to `WriteAppError(w, r, err)`.
- `WriteAppError` guarantees `5xx` internal details (`Cause`) are logged server-side and masked client-side (`SEC6`).

## Config / Env Vars
- None directly.

## Test Notes
- Unit tests (`response_test.go` using `net/http/httptest`):
  - `WriteJSON` buffers before writing headers; unmarshalable input (e.g., `make(chan int)`) produces `500 internal_error` instead of partial `200` output.
  - `WriteNoContent` sets `204` with empty body.
  - `DecodeJSON` accepts `application/json; charset=utf-8`, rejects `text/plain` (`415`), rejects unknown JSON fields and trailing JSON values (`400`), returns `errors.Is(err, ErrEmptyBody)` on empty body, and returns `413 payload_too_large` past `maxBytes`.
  - `WriteAppError` masks `500` `Cause` text (e.g., `"pq: password auth failed"`) while preserving `400`/`403`/`404`/`409`/`422`/`429` messages and attaching `request_id` from context.
  - `ParseUUIDParam` / `ParseOptionalUUIDQuery` reject malformed UUIDs (`400`) and accept absent optional query params.
  - `ParsePagination` defaults to `(1, defaultPerPage, 0)`, clamps `per_page > maxPerPage` to `maxPerPage`, and returns `400 validation_error` for `page=0` or `per_page=abc`.
