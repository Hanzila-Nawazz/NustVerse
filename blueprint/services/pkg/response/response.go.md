# Blueprint: `services/pkg/response/response.go`

## Purpose

> [!NOTE]
> The REVIEW.md queue names this file `services/pkg/response/response.go`. An equivalent
> file also appears in the queue as `services/pkg/httputil/response.go`. Both paths refer
> to the same conceptual helper; the canonical location used by all existing blueprints
> (see `services/resource/cmd/main.go.md`, `services/identity-catalogue/internal/handler/health.go.md`)
> is **`services/pkg/httputil/response.go`** (package `httputil`). This blueprint documents
> the `response` package at `services/pkg/response/response.go` as a **thin re-export
> shim** that delegates to `httputil`. If the team decides to consolidate into one path,
> delete the shim and update all imports.

Shared HTTP response helpers used by **all NustVerse Go HTTP handlers**. Provides
consistent JSON envelope formatting, error code mapping, and status-code helpers so every
service returns the same wire format to Kong and to the Next.js frontend.

---

## Package

```go
package response
```

---

## Imports

```go
import (
    "encoding/json"
    "net/http"
)
```

No third-party dependencies.

---

## Exports

### Response envelope

```go
// Envelope is the standard JSON wrapper for all API responses.
//
//   Success:  { "data": <T>,   "error": null }
//   Failure:  { "data": null,  "error": { "code": "...", "message": "..." } }
type Envelope[T any] struct {
    Data  *T         `json:"data"`
    Error *APIError  `json:"error"`
}

// APIError is embedded in every error response.
type APIError struct {
    Code    string `json:"code"`    // machine-readable, snake_case, e.g. "not_found"
    Message string `json:"message"` // human-readable; never expose internal DB errors
}
```

### Writing helpers

```go
// WriteJSON sets Content-Type to application/json, writes statusCode, and encodes v.
// If encoding fails it falls back to a 500 plain-text response.
func WriteJSON(w http.ResponseWriter, statusCode int, v any)

// WriteData is a convenience wrapper that wraps v in a success Envelope and writes it.
func WriteData[T any](w http.ResponseWriter, statusCode int, v T)

// WriteError wraps code and message in an error Envelope and writes it.
func WriteError(w http.ResponseWriter, statusCode int, code, message string)
```

### Common status helpers

```go
// OK writes 200 with data.
func OK[T any](w http.ResponseWriter, v T)

// Created writes 201 with data.
func Created[T any](w http.ResponseWriter, v T)

// NoContent writes 204 with no body.
func NoContent(w http.ResponseWriter)

// BadRequest writes 400 with the provided message.
func BadRequest(w http.ResponseWriter, message string)

// Unauthorized writes 401.
// code is always "unauthorized"; message describes the specific reason.
func Unauthorized(w http.ResponseWriter, message string)

// Forbidden writes 403.
// code is always "forbidden".
func Forbidden(w http.ResponseWriter, message string)

// NotFound writes 404.
// code is always "not_found".
func NotFound(w http.ResponseWriter, message string)

// Conflict writes 409.
// code is always "conflict"; used for duplicate-submission and unique-violation errors.
func Conflict(w http.ResponseWriter, message string)

// UnprocessableEntity writes 422.
// code is always "validation_error"; used for semantic validation failures.
func UnprocessableEntity(w http.ResponseWriter, message string)

// TooManyRequests writes 429.
// code is always "rate_limited".
func TooManyRequests(w http.ResponseWriter)

// InternalServerError writes 500.
// NEVER expose internal error details in the message.
func InternalServerError(w http.ResponseWriter)
```

---

## Standard error codes

| HTTP status | `code` field | When to use |
|---|---|---|
| 400 | `bad_request` | Missing / malformed request body or query params |
| 401 | `unauthorized` | JWT absent, invalid, or expired |
| 403 | `forbidden` | Valid JWT but insufficient role/scope |
| 404 | `not_found` | Resource, file, or catalogue entry does not exist |
| 409 | `conflict` | Idempotency key collision; duplicate vote/bookmark |
| 422 | `validation_error` | Business-rule violation (title too short, quota exceeded, etc.) |
| 429 | `rate_limited` | Kong or Redis rate limit exceeded |
| 500 | `internal_error` | Unexpected server error (DB unreachable, panic recovered, etc.) |

---

## Implementation

```go
func WriteJSON(w http.ResponseWriter, statusCode int, v any) {
    w.Header().Set("Content-Type", "application/json")
    w.WriteHeader(statusCode)
    if err := json.NewEncoder(w).Encode(v); err != nil {
        // Fallback: headers already sent; best effort.
        http.Error(w, `{"error":{"code":"internal_error","message":"response encoding failed"}}`,
            http.StatusInternalServerError)
    }
}

func WriteData[T any](w http.ResponseWriter, statusCode int, v T) {
    WriteJSON(w, statusCode, Envelope[T]{Data: &v})
}

func WriteError(w http.ResponseWriter, statusCode int, code, message string) {
    type errOnly struct {
        Data  any      `json:"data"`
        Error APIError `json:"error"`
    }
    WriteJSON(w, statusCode, errOnly{
        Error: APIError{Code: code, Message: message},
    })
}

func OK[T any](w http.ResponseWriter, v T)         { WriteData(w, http.StatusOK, v) }
func Created[T any](w http.ResponseWriter, v T)     { WriteData(w, http.StatusCreated, v) }
func NoContent(w http.ResponseWriter)               { w.WriteHeader(http.StatusNoContent) }
func BadRequest(w http.ResponseWriter, msg string)  { WriteError(w, 400, "bad_request", msg) }
func Unauthorized(w http.ResponseWriter, msg string){ WriteError(w, 401, "unauthorized", msg) }
func Forbidden(w http.ResponseWriter, msg string)   { WriteError(w, 403, "forbidden", msg) }
func NotFound(w http.ResponseWriter, msg string)    { WriteError(w, 404, "not_found", msg) }
func Conflict(w http.ResponseWriter, msg string)    { WriteError(w, 409, "conflict", msg) }
func UnprocessableEntity(w http.ResponseWriter, msg string) {
    WriteError(w, 422, "validation_error", msg)
}
func TooManyRequests(w http.ResponseWriter) { WriteError(w, 429, "rate_limited", "rate limit exceeded") }
func InternalServerError(w http.ResponseWriter) {
    WriteError(w, 500, "internal_error", "an unexpected error occurred")
}
```

---

## Connections to other files

| File | Relationship |
|---|---|
| `services/pkg/httputil/response.go` | Canonical duplicate; one of these two paths should be chosen as the single source of truth |
| `services/pkg/go.mod` | Module: `github.com/nustverse/services/pkg`; this package lives here |
| `services/pkg/errors/errors.go` | Domain error types that callers map to HTTP codes before calling `WriteError` |
| `services/resource/internal/handler/*` | All resource handlers import this package for `WriteData`, `WriteError`, etc. |
| `services/identity-catalogue/internal/handler/*` | All identity-catalogue handlers |
| `services/moderation-search/internal/handler/*` | All moderation-search handlers |
| `services/pkg/middleware/auth.go` | Calls `Unauthorized` / `Forbidden` on JWT failures |
| `services/pkg/middleware/logging.go` | Wraps `ResponseWriter` to capture status code for log entry |
| `services/go.work` | Workspace that links all service modules including `services/pkg` |

---

## Endpoints / logic owned

This is a library package. It owns no HTTP endpoints.

---

## DB tables / columns touched

None.

---

## Error handling

| Scenario | Behaviour |
|---|---|
| `json.NewEncoder(w).Encode(v)` fails | Attempts to write a plain-text 500 error. Because headers are already sent this is best-effort. Log the encoding failure via `slog.Error`. |
| Caller passes `nil` as data | `Envelope.Data` is `nil`; JSON output is `{ "data": null, "error": null }` |

---

## Config / env vars

None. This is a pure library with no runtime configuration.

---

## Test notes

- **Unit — `WriteData`**: create an `httptest.ResponseRecorder`; call `WriteData(w, 200, myStruct)`;
  assert status 200, `Content-Type: application/json`, body matches `{"data":{...},"error":null}`.
- **Unit — `WriteError`**: assert body matches `{"data":null,"error":{"code":"not_found","message":"..."}}`.
- **Unit — `NoContent`**: assert status 204, empty body.
- **Unit — `InternalServerError`**: assert status 500, `code == "internal_error"`,
  message does NOT contain any internal detail string.
- **Unit — `TooManyRequests`**: assert status 429, `code == "rate_limited"`.
- **Unit — encoding failure**: inject a type that cannot be marshalled (e.g. a channel);
  assert that `WriteJSON` does not panic and returns a 500-like response.
- **Contract**: the envelope shape must match what `frontend/src/lib/api/*.ts` expects
  (the `data` / `error` fields). Confirm during frontend integration.
- Coverage target ≥ 60% (MNT2). This file alone should be trivially above 90%.
