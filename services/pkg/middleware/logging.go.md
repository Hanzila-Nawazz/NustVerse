# `services/pkg/middleware/logging.go`

## Purpose
Provides structured JSON logging (`log/slog`), correlation/request ID propagation, panic recovery, and conditional gzip response compression (`PER4`: gzip JSON `> 1KB`, `SEC7`: never log secrets/tokens/PII) for all NustVerse Go HTTP microservices (`identity-catalogue`, `resource`, `moderation-search`) and background workers (`worker-file-check`, `worker-notification`).

**Architectural & Contradiction Reconciliation**:
- **Resolves `AccessLog` vs `Authenticate` Go context ordering**: In all three HTTP routers (`services/identity-catalogue/internal/router/router.go`, `services/resource/internal/router/router.go`, `services/moderation-search/internal/router/router.go`), `AccessLog` is mounted globally **before** per-route `Authenticate`. Because `r.WithContext(...)` inside `Authenticate` only updates the downstream `*http.Request`, `AccessLog` allocates a mutable request-scoped `*logAttrs` carrier in `r.Context()` before calling `next.ServeHTTP`, and `SetLogActorID(ctx, actor.UserID)` (invoked by `Authenticate` alongside `ContextWithActor`) records the authenticated `actor_id` so `AccessLog` always emits it on completion (falling back to `ActorFromContext(r.Context())` if `AccessLog` is mounted downstream).
- **Resolves `Recoverer` vs `Gzip` panic interaction**: `Gzip(1024)` buffers up to `1024` bytes before deciding whether to compress. Flushing buffered bytes in a `defer` would leak partial non-error output when `Recoverer` catches a downstream panic; therefore `Gzip` flushes its buffer **only** upon normal `next.ServeHTTP` return (`Finish()`), leaving `w` untouched on panic so `Recoverer` can cleanly emit `500 internal_error`.
- **Replaces `go.uber.org/zap` and legacy `config.Base`**: Uses Go standard-library `log/slog` (`services/pkg/go.mod`) initialized from `config.Load(serviceName)` (`APP_ENV`, `LOG_LEVEL`) rather than `zap` or the superseded `config.Base` stub.

## Imports
- `bufio`
- `bytes`
- `compress/gzip`
- `context`
- `errors`
- `io`
- `log/slog`
- `mime`
- `net`
- `net/http`
- `os`
- `runtime/debug`
- `strings`
- `sync`
- `time`
- `github.com/google/uuid`
- `github.com/nustverse/nustverse/services/pkg/httputil`

## Exports
```go
package middleware

const RequestIDHeader = "X-Request-Id"

func NewLogger(serviceName, env, level string) *slog.Logger
func ContextWithLogger(ctx context.Context, log *slog.Logger) context.Context
func LoggerFromContext(ctx context.Context) *slog.Logger
func SetLogActorID(ctx context.Context, actorID uuid.UUID)

func RequestID() func(http.Handler) http.Handler
func AccessLog(log *slog.Logger) func(http.Handler) http.Handler
func Recoverer(log *slog.Logger) func(http.Handler) http.Handler
func Gzip(minBytes int) func(http.Handler) http.Handler
```

Internal helpers & wrapper types:
```go
type loggerContextKey struct{}
type logAttrsContextKey struct{}

type logAttrs struct {
	mu      sync.Mutex
	actorID *uuid.UUID
}

type statusResponseWriter struct {
	w           http.ResponseWriter
	status      int
	wroteHeader bool
	bytes       int
}

type gzipResponseWriter struct {
	w           http.ResponseWriter
	minBytes    int
	buf         bytes.Buffer
	gz          *gzip.Writer
	decided     bool
	compressing bool
	wroteHeader bool
	status      int
}

func parseSlogLevel(level string) slog.Level
func isValidRequestID(id string) bool
func isCompressibleContentType(contentType string) bool
func acceptsGzip(r *http.Request) bool
```

## Connections to Other Files
- Imports `httputil.ContextWithRequestID`, `httputil.RequestIDFromContext`, and `httputil.WriteError` from `services/pkg/httputil/response.go` (strict one-way dependency: `middleware` -> `httputil`, preventing import cycles).
- Coordinates with `services/pkg/middleware/auth.go`: `Authenticate` calls `SetLogActorID(ctx, actor.UserID)` (and `AccessLog` also checks `ActorFromContext` as fallback) to attach `actor_id` to access logs.
- `NewLogger` is called at startup in:
  - `services/identity-catalogue/cmd/server/main.go`
  - `services/resource/cmd/server/main.go`
  - `services/moderation-search/cmd/server/main.go`
  - `services/worker-file-check/cmd/worker/main.go`
  - `services/worker-notification/cmd/worker/main.go`
- `RequestID`, `AccessLog`, `Recoverer`, and `Gzip(1024)` are mounted globally in:
  - `services/identity-catalogue/internal/router/router.go`
  - `services/resource/internal/router/router.go`
  - `services/moderation-search/internal/router/router.go`
- Reads `ServerConfig.Env` and `ServerConfig.LogLevel` from `services/pkg/config/config.go` (`infra/.env.example`).

## Endpoints / Logic Owned
*(Shared middleware package — exposes no HTTP routes directly.)*

- **Structured Logger Construction (`NewLogger`)**:
  - Parses `level` case-insensitively (`"debug"`, `"info"`, `"warn"`, `"error"`; defaults to `slog.LevelInfo`).
  - Uses `slog.NewJSONHandler(os.Stdout, &slog.HandlerOptions{Level: parsedLevel, ReplaceAttr: redactSensitiveAttr})` so stdout emits single-line JSON logs for Docker/AKS log collectors.
  - Attaches permanent top-level attributes `service` (`serviceName`) and `env` (`env`).
  - `redactSensitiveAttr` strips or masks reserved keys (`password`, `secret`, `token`, `authorization`, `cookie`, `presigned_url`, `dsn`) if accidentally passed as log attributes (`SEC7`, `AGENTS.md`).
- **Request Correlation (`RequestID`)**:
  - Reads `X-Request-Id` from incoming request headers.
  - Accepts non-empty ASCII tokens up to 64 characters matching `^[A-Za-z0-9._-]+$`; otherwise generates `uuid.NewString()`.
  - Sets `w.Header().Set(RequestIDHeader, reqID)` and stores it via `httputil.ContextWithRequestID(r.Context(), reqID)`.
- **Access Logging (`AccessLog`)**:
  - Attaches a request-scoped `*slog.Logger` (enriched with `"request_id"`) via `ContextWithLogger` and a mutable `*logAttrs` carrier into `r.Context()`.
  - Wraps `http.ResponseWriter` in `statusResponseWriter` (default `status = http.StatusOK`, guards against duplicate `WriteHeader`, implements `Unwrap() http.ResponseWriter` for `http.ResponseController`, and delegates `Flush()` / `Hijack()`).
  - Logs one JSON event after `next.ServeHTTP` returns:
    - Fields: `method`, `path` (`r.URL.Path` only — never logs raw query strings that may contain search terms or tokens), `status`, `duration_ms`, `bytes`, `request_id`, `remote_ip` (`r.RemoteAddr` normalized upstream by `RealIP`), and optional `actor_id` (UUID string when authenticated).
    - Log level: `slog.LevelDebug` for `/healthz`, `/readyz`, `/health/live`, `/health/ready` when `status < 400` (suppresses Kubernetes/Docker probe noise), `slog.LevelWarn` for `400..499`, `slog.LevelError` for `>= 500`, and `slog.LevelInfo` otherwise.
  - Never logs `Authorization`, `Cookie`, `X-Supabase-Hook-Secret`, presigned URLs, email addresses, or request/response bodies (`SEC7`, `AGENTS.md`).
- **Panic Recovery (`Recoverer`)**:
  - Defers `recover()` around `next.ServeHTTP(w, r)`.
  - If `rec == http.ErrAbortHandler`, re-panics immediately per `net/http` contract.
  - Otherwise logs at `slog.LevelError` (`method`, `path`, `request_id`, `panic`, `stack` via `debug.Stack()`) and, if headers have not yet been committed, calls `httputil.WriteError(w, r, http.StatusInternalServerError, "internal_error", "An internal error occurred")`.
- **Conditional Gzip Compression (`Gzip`, `PER4`)**:
  - Implements `PER4` (`gzip` JSON responses `> 1 KB` with `minBytes = 1024`).
  - Passes through directly when `minBytes <= 0`, `!acceptsGzip(r)`, `r.Header.Get("Upgrade") != ""`, or downstream already set `Content-Encoding`.
  - Wraps `w` in `gzipResponseWriter` implementing `Write`, `WriteHeader`, `Flush`, and `Unwrap`:
    - Leaves `204 No Content`, `304 Not Modified`, `HEAD` requests, and non-compressible `Content-Type`s (anything other than `application/json`, `text/*`, `application/problem+json`, checked via `mime.ParseMediaType`) uncompressed.
    - Buffers body bytes until buffered length reaches `minBytes` (`1024`):
      - If total body `< minBytes` when `Finish()` runs after normal handler return: writes raw buffered bytes without setting `Content-Encoding: gzip` (preserves original `Content-Length`).
      - Once buffered length `>= minBytes`: deletes `Content-Length`, sets `Content-Encoding: gzip`, adds `Vary: Accept-Encoding`, creates `gzip.NewWriter(w)`, writes buffered bytes, and streams subsequent writes through `gz`.
    - `Flush()` flushes buffered/compressed data on streaming responses and delegates to underlying `http.Flusher`.

## DB Tables & Columns Touched
- None.

## Error Handling
- Panics inside downstream handlers are converted into sanitized `500 internal_error` JSON envelopes (`ErrorResponse` with `request_id`) without leaking stack traces or SQL details to HTTP clients (`SEC6`).
- Duplicate `WriteHeader` calls on `statusResponseWriter` / `gzipResponseWriter` are ignored after the first call to prevent `http: superfluous response.WriteHeader call` log spam.
- `gzip.Writer.Close()` errors caused by client disconnects are logged at `slog.LevelDebug` without crashing the goroutine.

## Config / Env Vars
- Consumes from `services/pkg/config/config.go`:
  - `APP_ENV` (`local` | `staging` | `production`, attached as `env` log attribute)
  - `LOG_LEVEL` (`debug` | `info` | `warn` | `error`, default `info`)
  - Service identifier passed by caller (`identity-catalogue`, `resource`, `moderation-search`, `worker-file-check`, `worker-notification`).

## Test Notes
- Unit tests (`logging_test.go` using `httptest` and a `bytes.Buffer` `slog` sink):
  - `RequestID` echoes valid incoming `X-Request-Id` (`req-123_abc`) and replaces oversized (`> 64` chars) or invalid-character headers with a fresh UUID.
  - `AccessLog` captures status `201`/`404`/`500`, populates `actor_id` via `SetLogActorID` even when `AccessLog` wraps an inner auth middleware, logs `/healthz` `200` at `DEBUG` instead of `INFO`, and omits `Authorization` / query parameters.
  - `Recoverer` catches panics, emits `500` JSON `ErrorResponse` with `request_id`, logs stack trace once, and re-panics `http.ErrAbortHandler`.
  - `Gzip(1024)` leaves a 500-byte `application/json` response uncompressed, compresses a 2,048-byte `application/json` response (`Content-Encoding: gzip`, `Vary: Accept-Encoding`, gunzipped output matches input), skips `204 No Content` and `image/png`, and does NOT flush partial buffered bytes if a handler panics before `Recoverer` responds.
