# `services/moderation-search/cmd/main.go`

## Purpose
Alternative entrypoint shim for the `moderation-search` microservice, placed at `services/moderation-search/cmd/main.go`. This file exists as a thin wrapper that delegates entirely to the canonical entrypoint at `services/moderation-search/cmd/server/main.go`. In a Go workspace (`services/go.work`), the canonical `cmd/server/main.go` is the only package that needs to exist for Docker builds; this file (if kept) should re-export or immediately call `run()` from the server package, or be removed in favour of a single binary.

> **Note**: The authoritative entrypoint is documented in full at `services/moderation-search/cmd/server/main.go.md`. This file at `cmd/main.go` is a legacy stub and may cause a duplicate `package main` conflict if both paths are built together. The recommended resolution is **one** entrypoint: `cmd/server/main.go`. If `cmd/main.go` is retained (e.g. for a simpler CLI `go run ./cmd/`), it must be in a distinct module sub-path and not conflict with `cmd/server/main.go`.

## Package
```go
package main
```

## Imports
```go
import (
    "context"
    "fmt"
    "os"
    "os/signal"
    "syscall"
)
```

If this file is kept as the sole entrypoint (and `cmd/server/` is removed or the binary is built from `cmd/`):

```go
import (
    "context"
    "errors"
    "fmt"
    "log/slog"
    "net/http"
    "os"
    "os/signal"
    "syscall"
    "time"

    "github.com/redis/go-redis/v9"
    "golang.org/x/sync/errgroup"
    "github.com/nustverse/nustverse/services/moderation-search/internal/handler"
    "github.com/nustverse/nustverse/services/moderation-search/internal/repository"
    "github.com/nustverse/nustverse/services/moderation-search/internal/router"
    "github.com/nustverse/nustverse/services/moderation-search/internal/service"
    "github.com/nustverse/nustverse/services/pkg/config"
    "github.com/nustverse/nustverse/services/pkg/db"
    "github.com/nustverse/nustverse/services/pkg/events"
    "github.com/nustverse/nustverse/services/pkg/middleware"
    "github.com/nustverse/nustverse/services/pkg/storage"
    "github.com/nustverse/nustverse/services/pkg/telemetry"
)
```

## Exported Structs, Interfaces & Functions
```go
package main

// version is injected at build time:
// go build -ldflags "-X main.version=$(git describe --tags --always)" ./cmd/
var version = "dev"

func main()
```

Internal helpers (mirror `cmd/server/main.go` exactly if this is the sole entrypoint):
```go
func run(ctx context.Context) error
func newRedisClient(ctx context.Context, cfg config.RedisConfig) (*redis.Client, error)
```

## Startup Sequence (matches `cmd/server/main.go`)
1. `config.Load("moderation-search")` — reads env vars; exits with code `1` on invalid config.
2. Construct `slog.Logger` via `middleware.NewLogger(cfg.LogLevel)`.
3. 15-second bounded startup context: open `db.NewPool`, `redis.Client`, `middleware.NewVerifier`, `storage.NewClient`, `events.NewClient` + `EnsureStream`.
4. Wire repositories → services → handlers → `router.New(...)`.
5. Construct `events.NewOutboxRelay`.
6. `signal.NotifyContext(ctx, syscall.SIGINT, syscall.SIGTERM)`.
7. `errgroup.WithContext`: HTTP server goroutine + `outboxRelay.Run` goroutine.
8. On signal: `healthChecker.SetDraining(true)` → `srv.Shutdown` (bounded 15 s) → cancel relay context → close NATS/Redis/DB/verifier.

## Connections to Other Files
- `services/pkg/config/config.go` — `config.Load("moderation-search")`
- `services/pkg/middleware/logging.go` — `middleware.NewLogger`
- `services/pkg/db/postgres.go` — `db.NewPool`
- `services/pkg/middleware/auth.go` — `middleware.NewVerifier`
- `services/pkg/middleware/ratelimit.go` — `middleware.NewLimiter`
- `services/pkg/storage/storage.go` — `storage.NewClient` (for admin permanent resource deletion cleanup)
- `services/pkg/events/nats.go` — `events.NewClient`, `EnsureStream`
- `services/pkg/events/outbox.go` — `events.NewOutboxRelay`
- `services/pkg/telemetry/health.go` — `telemetry.NewChecker`
- `services/moderation-search/internal/repository` — `repository.NewModerationRepo`, `repository.NewSearchRepo`, `repository.NewNotificationRepo`
- `services/moderation-search/internal/service` — `service.NewModerationService`, `service.NewSearchService`, `service.NewNotificationService`
- `services/moderation-search/internal/handler` — `handler.NewModerationHandler`, `handler.NewSearchHandler`, `handler.NewNotificationHandler`
- `services/moderation-search/internal/router/router.go` — `router.New(...)`
- Built by `infra/docker/service.Dockerfile` with `SERVICE=moderation-search`; orchestrated via `infra/docker-compose.yml` and `infra/k8s/keda-and-hpa.yml`

## Endpoints / Logic Owned
This file owns no HTTP endpoints directly. The full route table is registered by `services/moderation-search/internal/router/router.go`:

```
GET  /healthz/live     → telemetry liveness probe
GET  /healthz/ready    → telemetry readiness probe (503 during drain)

[Authenticate middleware: Supabase JWT + complete-profile check]
GET  /api/v1/search                    → SearchHandler.Search (SRCH1-6)
GET  /api/v1/search/suggestions        → SearchHandler.Suggest (SRCH7)

[Authenticate + Moderator or Administrator role]
GET  /api/v1/moderation/queue                      → ModerationHandler.ListQueue (MOD2)
GET  /api/v1/moderation/resources/{id}             → ModerationHandler.GetDetail (MOD3)
POST /api/v1/moderation/resources/{id}/review      → ModerationHandler.ReviewResource (MOD3-6)
GET  /api/v1/catalogue/requests/queue              → ModerationHandler.ListCatalogueQueue (CAT5)
POST /api/v1/catalogue/requests/{id}/review        → ModerationHandler.ReviewCatalogueRequest (CAT5)

[Authenticate + Administrator role]
GET  /api/v1/admin/audit-logs                      → ModerationHandler.ListAuditLogs (ADM4)
GET  /api/v1/admin/no-result-queries               → SearchHandler.ListNoResultQueries (ADM5, SRCH9)
GET  /api/v1/resources/{id}/audit-history          → ModerationHandler.GetResourceAuditHistory

[Authenticate + own account]
GET  /api/v1/me/notifications                      → NotificationHandler.List (NOTF5)
GET  /api/v1/me/notifications/unread-count         → NotificationHandler.UnreadCount (NOTF5)
POST /api/v1/me/notifications/{id}/read            → NotificationHandler.MarkRead (NOTF5)
POST /api/v1/me/notifications/read-all             → NotificationHandler.MarkAllRead (NOTF5)
GET  /api/v1/me/notifications/preferences          → NotificationHandler.GetPreferences (NOTF6)
PUT  /api/v1/me/notifications/preferences          → NotificationHandler.UpdatePreferences (NOTF6)
GET  /api/v1/me/course-follows                     → NotificationHandler.ListFollows (NOTF4)
POST /api/v1/me/course-follows/{courseId}          → NotificationHandler.FollowCourse (NOTF4)
DELETE /api/v1/me/course-follows/{courseId}        → NotificationHandler.UnfollowCourse (NOTF4)
```

## DB Tables / Columns Touched
Via repositories and `events.OutboxRelay`:
- `public.resource_search_documents` (`resource_id`, `title`, `course_title`, `document`)
- `public.search_no_results` (`id`, `query`, `created_at`)
- `public.resources` (`id`, `status`, `title`, `offering_id`, `resource_type_id`, `current_revision_id`, `pending_since`, `published_at`, `uploader_id`)
- `public.resource_revisions` (`id`, `resource_id`, `content_kind`, `link_url`, `check_status`)
- `public.resource_files` (`id`, `revision_id`, `slot`, `original_name`, `byte_size`, `storage_state`, `detected_format`, `sha256`, `antivirus_result`, `check_status`, `extracted_text`, `extracted_pages`, `duplicate_of_file_id`)
- `public.resource_duplicate_flags`, `public.resource_reports`
- `public.catalogue_requests` (`id`, `requester_id`, `programme_id`, `kind`, `proposed_name`, `proposed_code`, `status`, `resolved_course_id`, `resolved_instructor_id`, `reviewed_by`, `reviewed_at`, `review_reason`)
- `public.audit_log` (`id`, `actor_id`, `entity_type`, `entity_id`, `action`, `reason`, `details`, `created_at`)
- `public.notifications` (`id`, `user_id`, `event_id`, `kind`, `created_at`, `read_at`)
- `public.notification_preferences` (`user_id`, `email_enabled`)
- `public.course_follows` (`user_id`, `course_id`, `created_at`)
- `public.event_outbox` (`id`, `topic`, `entity_id`, `payload`, `created_at`, `delivered_at`) — polled and updated by `OutboxRelay`
- `public.moderation_queue` view — via `ModerationRepo.ListQueue`
- `app_private.search_resources(...)`, `app_private.search_suggestions(...)`, `app_private.review_resource(...)`, `app_private.review_catalogue_request(...)`, `app_private.can_moderate_course(...)`
- `public.profiles`, `public.user_roles`, `public.moderator_scopes` — via auth middleware `Verifier`

## Error Handling
- Startup failure (bad config, DB unreachable, Redis unreachable, NATS unavailable, Storage unreachable) → structured `slog.Error` and `os.Exit(1)`.
- HTTP handler errors returned as JSON `ErrorResponse` via `services/pkg/httputil/response.go` with appropriate HTTP status codes (`400`, `401`, `403`, `404`, `409`, `422`, `429`, `500`).
- `OutboxRelay` NATS publish failures: bounded exponential backoff; never kills the HTTP server.
- Unexpected `http.ListenAndServe` exit (non-`http.ErrServerClosed`) cancels the `errgroup` context and triggers graceful shutdown.

## Config / Env Vars
All consumed via `config.Load("moderation-search")` from `services/pkg/config/config.go`:

| Variable | Default | Purpose |
|---|---|---|
| `APP_ENV` | `development` | Environment tag for logging |
| `HOST` | `0.0.0.0` | Listen host |
| `PORT` | `8083` | Listen port (Kong upstreams target `:8083`) |
| `LOG_LEVEL` | `info` | `debug`/`info`/`warn`/`error` |
| `CORS_ALLOWED_ORIGINS` | — | Comma-separated origins for CORS preflight |
| `READ_TIMEOUT` | `10s` | HTTP server read timeout |
| `WRITE_TIMEOUT` | `30s` | HTTP server write timeout (search may be slow) |
| `SHUTDOWN_TIMEOUT` | `15s` | Graceful shutdown deadline |
| `DATABASE_URL` | — | PostgreSQL 17.12 DSN (Supabase, no pooler) |
| `DB_MAX_CONNS` | `20` | pgxpool max connections |
| `DB_MIN_CONNS` | `2` | pgxpool min connections |
| `DB_STATEMENT_TIMEOUT` | `5s` | Per-query timeout (search `app_private.search_resources` ≤ 1.5 s p95) |
| `SUPABASE_URL` | — | For Verifier JWKS endpoint |
| `SUPABASE_JWKS_URL` | — | GoTrue JWKS URL |
| `SUPABASE_JWT_ISSUER` | — | Expected JWT `iss` claim |
| `SUPABASE_JWT_AUDIENCE` | — | Expected JWT `aud` claim |
| `SUPABASE_JWT_SECRET` | — | Local-dev HS256 fallback secret (never commit) |
| `JWKS_CACHE_TTL` | `5m` | JWKS refresh interval |
| `STATUS_CACHE_TTL` | `30s` | Redis profile-status cache TTL |
| `REDIS_ADDR` | — | Redis host:port for rate limiting |
| `REDIS_PASSWORD` | — | Redis auth |
| `REDIS_DB` | `0` | Redis DB index |
| `RATE_LIMIT_RPM` | `60` | Requests per minute per IP for search (`SEC4`) |
| `NATS_URL` | — | NATS JetStream URL |
| `NATS_STREAM_NAME` | `NUSTVERSE_EVENTS` | JetStream stream name |
| `NATS_SUBJECT_PREFIX` | `nustverse` | Subject prefix for published events |
| `OUTBOX_POLL_INTERVAL` | `2s` | Outbox relay polling interval |
| `OUTBOX_BATCH_SIZE` | `50` | Max rows per outbox relay batch |
| `STORAGE_PROVIDER` | `minio` | `minio` or `azureblob` |
| `STORAGE_ENDPOINT` | — | Storage endpoint URL |
| `STORAGE_ACCESS_KEY` | — | Storage access key |
| `STORAGE_SECRET_KEY` | — | Storage secret key |
| `STORAGE_QUARANTINE_BUCKET` | `nustverse-quarantine` | Quarantine bucket name |
| `STORAGE_CLEAN_BUCKET` | `nustverse-clean` | Clean resource bucket name |
| `SEARCH_LOG_NO_RESULTS` | `true` | Whether to write zero-result queries to `search_no_results` |

## Test Notes
Smoke test (`services/moderation-search/cmd/main_test.go`):
- Missing `DATABASE_URL` → `run()` returns non-nil error; `main()` exits with code 1.
- Calling context cancel → `/healthz/ready` returns `503 Service Unavailable` with `{"status":"draining"}`; active HTTP connections finish before process exit.
- `OutboxRelay.Run` exits cleanly when relay context is cancelled; no goroutine leak detected by `goleak`.
