# Blueprint: `services/resource/cmd/main.go`

## Purpose
Binary entry-point for the **Resource service**. Reads configuration, initialises shared infrastructure (database pool, object-storage client, NATS connection, structured logger), wires dependency-injected repositories → services → handlers, registers the HTTP router, starts the server, and blocks until an OS signal (`SIGINT` / `SIGTERM`) triggers a graceful shutdown with a 15-second drain timeout.

---

## Package

```go
package main
```

---

## Imports

```go
import (
    "context"
    "log/slog"
    "net/http"
    "os"
    "os/signal"
    "syscall"
    "time"

    "github.com/nustverse/services/pkg/config"      // services/pkg/config/config.go
    "github.com/nustverse/services/pkg/db"           // services/pkg/db/pool.go (or postgres.go)
    "github.com/nustverse/services/pkg/middleware"   // services/pkg/middleware/auth.go, logging.go, ratelimit.go
    "github.com/nustverse/services/pkg/nats"         // services/pkg/nats/client.go
    "github.com/nustverse/services/pkg/storage"      // services/pkg/storage/storage.go
    "github.com/nustverse/services/pkg/httputil"     // services/pkg/httputil/response.go
    "github.com/nustverse/services/pkg/telemetry"    // services/pkg/telemetry/health.go

    repo      "github.com/nustverse/resource/internal/repository" // services/resource/internal/repository/
    svc       "github.com/nustverse/resource/internal/service"    // services/resource/internal/service/
    handler   "github.com/nustverse/resource/internal/handler"    // services/resource/internal/handler/
    "github.com/nustverse/resource/internal/router"               // services/resource/internal/router/router.go
)
```

---

## Exports

This is a `package main`; there are no exported symbols. `main()` is the only entry-point.

---

## `main()` logic (step-by-step)

```go
func main() {
    // 1. Load validated config (panics on missing required vars).
    cfg := config.Load()

    // 2. Structured logger (JSON in production, text in development).
    logger := slog.New(slog.NewJSONHandler(os.Stdout, &slog.HandlerOptions{Level: cfg.LogLevel}))
    slog.SetDefault(logger)

    // 3. PostgreSQL pool – uses DATABASE_URL (service-role, bypasses RLS).
    pool, err := db.NewPool(cfg.DatabaseURL)
    mustOK(err, "db pool")

    // 4. Object storage (MinIO for local dev, Azure Blob for AKS).
    store, err := storage.New(cfg.Storage)
    mustOK(err, "object storage")

    // 5. NATS JetStream client.
    nc, err := nats.New(cfg.NATSUrl)
    mustOK(err, "nats")
    defer nc.Close()

    // 6. Wire repositories.
    fileRepo    := repo.NewFileRepository(pool)
    resourceRepo := repo.NewResourceRepository(pool)
    interactionRepo := repo.NewInteractionRepository(pool)

    // 7. Wire services.
    uploadSvc   := svc.NewUploadService(resourceRepo, fileRepo, store, nc)
    resourceSvc := svc.NewResourceService(resourceRepo, interactionRepo, store)
    eventSvc    := svc.NewEventService(nc)

    // 8. Wire handlers.
    uploadH      := handler.NewUploadHandler(uploadSvc)
    resourceH    := handler.NewResourceHandler(resourceSvc)
    interactionH := handler.NewInteractionHandler(resourceSvc)
    draftH       := handler.NewDraftHandler(uploadSvc)
    downloadH    := handler.NewDownloadHandler(resourceSvc, store)
    healthH      := telemetry.NewHealthHandler(pool, nc)

    // 9. Build router.
    r := router.New(healthH, uploadH, resourceH, interactionH, draftH, downloadH,
        middleware.JWT(cfg.JWTSecret),
        middleware.RequestLogger(logger),
        middleware.RateLimit(cfg.Redis),
    )

    // 10. HTTP server.
    srv := &http.Server{
        Addr:         ":" + cfg.Port,         // default :8081
        Handler:      r,
        ReadTimeout:  15 * time.Second,
        WriteTimeout: 30 * time.Second,
        IdleTimeout:  120 * time.Second,
    }

    // 11. Graceful shutdown on SIGINT/SIGTERM.
    go func() {
        logger.Info("resource service starting", "addr", srv.Addr)
        if err := srv.ListenAndServe(); err != nil && err != http.ErrServerClosed {
            logger.Error("listen error", "err", err)
            os.Exit(1)
        }
    }()
    quit := make(chan os.Signal, 1)
    signal.Notify(quit, syscall.SIGINT, syscall.SIGTERM)
    <-quit
    ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
    defer cancel()
    _ = srv.Shutdown(ctx)
    pool.Close()
    logger.Info("resource service stopped")
}

func mustOK(err error, label string) {
    if err != nil {
        slog.Error("startup failure", "component", label, "err", err)
        os.Exit(1)
    }
}
```

---

## Connections to other files

| File | Role |
|---|---|
| `services/pkg/config/config.go` | Loads and validates all env vars |
| `services/pkg/db/pool.go` | Creates `*pgxpool.Pool` for PostgreSQL (service-role; bypasses RLS) |
| `services/pkg/storage/storage.go` | Storage interface + factory |
| `services/pkg/nats/client.go` | NATS JetStream wrapper |
| `services/pkg/middleware/auth.go` | JWT validation middleware |
| `services/pkg/middleware/logging.go` | Structured request logging |
| `services/pkg/middleware/ratelimit.go` | IP-based rate limiting via Redis |
| `services/pkg/telemetry/health.go` | `/health` handler |
| `services/pkg/httputil/response.go` | JSON response helpers |
| `services/resource/internal/router/router.go` | Registers all routes |
| `services/resource/internal/repository/file.go` | File metadata repo |
| `services/resource/internal/repository/resource.go` | Resource repo |
| `services/resource/internal/repository/interaction.go` | Votes/bookmarks/reports repo |
| `services/resource/internal/service/upload.go` | Upload orchestration |
| `services/resource/internal/service/resource.go` | Resource read/state service |
| `services/resource/internal/service/event.go` | NATS publishing helpers |
| `services/resource/internal/handler/upload.go` | Upload HTTP handlers |
| `services/resource/internal/handler/resource.go` | Resource HTTP handlers |
| `services/resource/internal/handler/interaction.go` | Interaction HTTP handlers |
| `services/resource/internal/handler/draft.go` | Draft CRUD handlers |
| `services/resource/internal/handler/download.go` | Signed-URL download handler |
| `services/resource/go.mod` | Module: `github.com/nustverse/resource` |
| `services/go.work` | Workspace that links all service modules |

---

## Endpoints / HTTP

The HTTP routes are registered in `router.go`; this file only configures the server. See `services/resource/internal/router/router.go.md` for the full route table.

**Default port:** `8081` (overridden by `PORT` env var).

---

## DB tables touched (indirectly via repositories)

`resources`, `resource_revisions`, `resource_files`, `resource_tags`, `upload_sessions`, `upload_daily_usage`, `resource_submissions`, `file_check_jobs`, `file_hash_claims`, `resource_duplicate_flags`, `bookmarks`, `helpful_votes`, `resource_reports`, `resource_downloads`, `resource_search_documents`, `tags`, `course_offerings`, `courses`, `resource_types`

(All accessed through the service-role pool; RLS is bypassed at the connection level as approved in PROJECT_CONTEXT.md.)

---

## Error handling

- `mustOK` helper: logs `slog.Error` and calls `os.Exit(1)` for any startup failure (missing DSN, unreachable DB, etc.).
- Graceful shutdown: 15-second context; connections drain before pool close.
- HTTP errors propagated by handlers via `httputil.WriteError`.

---

## Config / env vars

| Variable | Required | Default | Description |
|---|---|---|---|
| `DATABASE_URL` | ✅ | — | PostgreSQL DSN with service-role credentials |
| `JWT_SECRET` | ✅ | — | HS256 secret; must match Supabase Auth issuer |
| `NATS_URL` | ✅ | — | e.g. `nats://nats:4222` |
| `PORT` | ✗ | `8081` | Listening port |
| `STORAGE_PROVIDER` | ✅ | — | `minio` or `azureblob` |
| `MINIO_ENDPOINT` | ✗ | — | Required when `STORAGE_PROVIDER=minio` |
| `MINIO_ACCESS_KEY` | ✗ | — | MinIO access key |
| `MINIO_SECRET_KEY` | ✗ | — | MinIO secret key |
| `AZURE_STORAGE_ACCOUNT` | ✗ | — | Required when `STORAGE_PROVIDER=azureblob` |
| `AZURE_STORAGE_KEY` | ✗ | — | Azure storage account key |
| `REDIS_URL` | ✅ | — | Redis DSN for rate-limit counters |
| `LOG_LEVEL` | ✗ | `info` | `debug`, `info`, `warn`, `error` |
| `QUARANTINE_BUCKET` | ✅ | — | Object-storage bucket/container for uploads pre-scan |

---

## Test notes

- **Unit**: mock all infrastructure interfaces; call `main()` via `httptest.NewServer` to verify startup wiring.
- **Integration**: spin up PostgreSQL + NATS + MinIO (docker-compose); submit a draft resource end-to-end (create draft → upload file → submit → job queued in `file_check_jobs`).
- **Shutdown**: send `SIGTERM` to process; assert all in-flight HTTP requests complete within 15 s and pool closes cleanly.
- Coverage target ≥ 60% per MNT2.
