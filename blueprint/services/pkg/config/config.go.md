# Blueprint: `services/pkg/config/config.go`

## Purpose

Shared configuration loader for **all Go microservices** in the NustVerse mono-repo
(`resource`, `identity-catalogue`, `moderation-search`, `notification-worker`,
`file-check-worker`). Reads environment variables, validates that every required variable
is non-empty, coerces values into typed fields (port numbers, log levels, durations), and
returns a single `Config` struct. Each service calls `config.Load()` from its `main()` and
panics / exits on missing required vars — no service starts with a broken configuration.

This package lives in `services/pkg/` (the shared Go workspace module
`github.com/nustverse/services/pkg`) and is imported by every service entry-point.

---

## Package

```go
package config
```

---

## Imports

```go
import (
    "fmt"
    "log/slog"
    "os"
    "strconv"
    "strings"
    "time"
)
```

No third-party dependencies — only the standard library, to keep the shared package
lightweight and free of version conflicts between services.

---

## Exports

### Primary type

```go
// Config holds all runtime configuration for a NustVerse Go service.
// Fields not relevant to a particular service are left at their zero value.
type Config struct {
    // Network
    Port string // listening port, e.g. "8080"; sourced from PORT (default "8080")

    // PostgreSQL — service-role DSN; bypasses RLS as approved in PROJECT_CONTEXT.md.
    DatabaseURL string // DATABASE_URL (required)

    // Supabase / JWT
    JWTSecret string // JWT_SECRET — HS256 shared secret matching Supabase Auth (required)

    // NATS JetStream
    NATSUrl string // NATS_URL, e.g. "nats://nats:4222" (required for event-driven services)

    // Redis (rate limiting)
    RedisURL string // REDIS_URL (required for services behind Kong rate-limit middleware)

    // Object storage
    Storage StorageConfig

    // ClamAV (file-check-worker only)
    ClamAVAddr string // CLAMAV_ADDR, e.g. "clamav:3310"

    // SMTP (notification-worker only)
    SMTP SMTPConfig

    // Logging
    LogLevel slog.Level // LOG_LEVEL: "debug"|"info"|"warn"|"error"; default "info"
}

// StorageConfig groups object-storage environment variables.
// The provider field selects the active implementation.
type StorageConfig struct {
    Provider string // STORAGE_PROVIDER: "minio" or "azureblob"

    // MinIO (local dev / on-prem)
    MinioEndpoint  string // MINIO_ENDPOINT,   e.g. "minio:9000"
    MinioAccessKey string // MINIO_ACCESS_KEY
    MinioSecretKey string // MINIO_SECRET_KEY
    MinioUseSSL    bool   // MINIO_USE_SSL     (default false)

    // Azure Blob Storage (AKS production)
    AzureAccount string // AZURE_STORAGE_ACCOUNT
    AzureKey     string // AZURE_STORAGE_KEY

    // Bucket / container names
    QuarantineBucket string // QUARANTINE_BUCKET (required for resource + file-check services)
    PublicBucket     string // PUBLIC_BUCKET     (clean files moved here after scan)
}

// SMTPConfig groups SMTP credentials for the notification worker.
type SMTPConfig struct {
    Host     string // SMTP_HOST (required for notification-worker)
    Port     int    // SMTP_PORT (default 587)
    Username string // SMTP_USERNAME
    Password string // SMTP_PASSWORD
    From     string // SMTP_FROM, e.g. "noreply@nustverse.edu.pk"
}
```

### Constructor

```go
// Load reads environment variables and returns a validated Config.
// It calls os.Exit(1) (via mustEnv / logFatal) if any required variable is absent or invalid.
// Services call this once at startup before wiring any infrastructure.
func Load() Config
```

### Internal helpers (unexported)

```go
// mustEnv returns the value of the named env var or logs an error and calls os.Exit(1).
func mustEnv(key string) string

// getEnv returns the value of the named env var or the provided default.
func getEnv(key, defaultVal string) string

// parseLevel maps a string such as "debug" to a slog.Level. Returns slog.LevelInfo on unknown input.
func parseLevel(s string) slog.Level

// parseBool returns true for "1", "true", "yes" (case-insensitive), false otherwise.
func parseBool(s string) bool

// mustPort validates that s is a non-empty numeric string in [1, 65535].
func mustPort(key, s string) string
```

---

## `Load()` logic

```go
func Load() Config {
    cfg := Config{}

    // Port — optional, default "8080"
    cfg.Port = mustPort("PORT", getEnv("PORT", "8080"))

    // Database
    cfg.DatabaseURL = mustEnv("DATABASE_URL")

    // JWT
    cfg.JWTSecret = mustEnv("JWT_SECRET")

    // NATS — required only when the service uses events; zero value accepted
    cfg.NATSUrl = getEnv("NATS_URL", "")

    // Redis
    cfg.RedisURL = getEnv("REDIS_URL", "")

    // Log level
    cfg.LogLevel = parseLevel(getEnv("LOG_LEVEL", "info"))

    // Storage
    cfg.Storage = StorageConfig{
        Provider:         getEnv("STORAGE_PROVIDER", "minio"),
        MinioEndpoint:    getEnv("MINIO_ENDPOINT", ""),
        MinioAccessKey:   getEnv("MINIO_ACCESS_KEY", ""),
        MinioSecretKey:   getEnv("MINIO_SECRET_KEY", ""),
        MinioUseSSL:      parseBool(getEnv("MINIO_USE_SSL", "false")),
        AzureAccount:     getEnv("AZURE_STORAGE_ACCOUNT", ""),
        AzureKey:         getEnv("AZURE_STORAGE_KEY", ""),
        QuarantineBucket: getEnv("QUARANTINE_BUCKET", ""),
        PublicBucket:     getEnv("PUBLIC_BUCKET", ""),
    }

    // ClamAV (file-check-worker)
    cfg.ClamAVAddr = getEnv("CLAMAV_ADDR", "clamav:3310")

    // SMTP (notification-worker)
    smtpPortStr := getEnv("SMTP_PORT", "587")
    smtpPort, err := strconv.Atoi(smtpPortStr)
    if err != nil || smtpPort < 1 || smtpPort > 65535 {
        smtpPort = 587
    }
    cfg.SMTP = SMTPConfig{
        Host:     getEnv("SMTP_HOST", ""),
        Port:     smtpPort,
        Username: getEnv("SMTP_USERNAME", ""),
        Password: getEnv("SMTP_PASSWORD", ""),
        From:     getEnv("SMTP_FROM", ""),
    }

    return cfg
}
```

> [!IMPORTANT]
> `DATABASE_URL` and `JWT_SECRET` are always required. `NATS_URL` is required for
> `resource`, `notification-worker`, and `file-check-worker`. `REDIS_URL` is required when
> the Kong rate-limit middleware is wired. `SMTP_HOST` is required for `notification-worker`.
> Services that do not need a field leave it empty; they must not call `mustEnv` for vars they
> don't own.

---

## Connections to other files

| File | Relationship |
|---|---|
| `services/resource/cmd/main.go` | Calls `config.Load()` at startup; uses `cfg.DatabaseURL`, `cfg.JWTSecret`, `cfg.NATSUrl`, `cfg.RedisURL`, `cfg.Storage`, `cfg.Port`, `cfg.LogLevel` |
| `services/identity-catalogue/cmd/main.go` | Same pattern; additionally uses `cfg.JWTSecret` for JWT middleware |
| `services/moderation-search/cmd/main.go` | Same pattern |
| `services/notification-worker/cmd/main.go` | Uses `cfg.DatabaseURL`, `cfg.NATSUrl`, `cfg.SMTP`, `cfg.LogLevel` |
| `services/file-check-worker/cmd/main.go` | Uses `cfg.DatabaseURL`, `cfg.NATSUrl`, `cfg.ClamAVAddr`, `cfg.Storage`, `cfg.LogLevel` |
| `services/pkg/middleware/auth.go` | Receives `cfg.JWTSecret` as a parameter to `middleware.JWT()` |
| `services/pkg/middleware/ratelimit.go` | Receives `cfg.RedisURL` as a parameter |
| `services/pkg/db/pool.go` | Receives `cfg.DatabaseURL` |
| `services/pkg/nats/client.go` | Receives `cfg.NATSUrl` |
| `services/pkg/storage/storage.go` | Receives `cfg.Storage` |
| `services/pkg/go.mod` | Module: `github.com/nustverse/services/pkg`; config lives here |
| `services/go.work` | Workspace that links all service modules including `services/pkg` |

---

## Endpoints / logic owned

This is a library package; it owns no HTTP endpoints. Its only public entry-point is `Load()`.

---

## DB tables / columns touched

None. `config.go` reads environment variables only.

---

## Error handling

| Scenario | Behaviour |
|---|---|
| Required env var is empty | `mustEnv` logs `slog.Error` with the variable name and calls `os.Exit(1)` |
| `PORT` is non-numeric or out of range | `mustPort` logs and exits |
| `SMTP_PORT` is invalid | Silently falls back to `587` (non-critical; service still starts) |
| Unknown `LOG_LEVEL` | Falls back to `slog.LevelInfo` |

> [!CAUTION]
> Never log the values of `JWT_SECRET`, `DATABASE_URL`, `MINIO_SECRET_KEY`,
> `AZURE_STORAGE_KEY`, or `SMTP_PASSWORD`. Only log the variable **names** in error messages.

---

## Config / env vars

| Variable | Required | Default | Used by |
|---|---|---|---|
| `PORT` | No | `8080` | All services |
| `DATABASE_URL` | **Yes** | — | All services |
| `JWT_SECRET` | **Yes** | — | All HTTP services |
| `NATS_URL` | Conditional | — | resource, file-check-worker, notification-worker |
| `REDIS_URL` | Conditional | — | All HTTP services (rate limit) |
| `LOG_LEVEL` | No | `info` | All services |
| `STORAGE_PROVIDER` | No | `minio` | resource, file-check-worker |
| `MINIO_ENDPOINT` | Conditional | — | When `STORAGE_PROVIDER=minio` |
| `MINIO_ACCESS_KEY` | Conditional | — | When `STORAGE_PROVIDER=minio` |
| `MINIO_SECRET_KEY` | Conditional | — | When `STORAGE_PROVIDER=minio` |
| `MINIO_USE_SSL` | No | `false` | When `STORAGE_PROVIDER=minio` |
| `AZURE_STORAGE_ACCOUNT` | Conditional | — | When `STORAGE_PROVIDER=azureblob` |
| `AZURE_STORAGE_KEY` | Conditional | — | When `STORAGE_PROVIDER=azureblob` |
| `QUARANTINE_BUCKET` | Conditional | — | resource, file-check-worker |
| `PUBLIC_BUCKET` | Conditional | — | resource, file-check-worker |
| `CLAMAV_ADDR` | No | `clamav:3310` | file-check-worker |
| `SMTP_HOST` | Conditional | — | notification-worker |
| `SMTP_PORT` | No | `587` | notification-worker |
| `SMTP_USERNAME` | Conditional | — | notification-worker |
| `SMTP_PASSWORD` | Conditional | — | notification-worker |
| `SMTP_FROM` | Conditional | — | notification-worker |

---

## Test notes

- **Unit — required missing**: `t.Setenv("DATABASE_URL", "")` then verify `os.Exit(1)` via
  `exec.Command` subprocess pattern.
- **Unit — valid full config**: set all env vars; call `Load()`; assert all fields equal
  expected values, including `StorageConfig`, `SMTPConfig`, log level coercion.
- **Unit — defaults**: omit optional vars; assert `Port == "8080"`, `LogLevel == slog.LevelInfo`,
  `SMTP.Port == 587`, `ClamAVAddr == "clamav:3310"`.
- **Unit — invalid PORT**: set `PORT=99999`; expect `os.Exit(1)`.
- **Security**: assert that no call to `fmt.Println` / `slog.*` emits secret values when
  mustEnv fails (check subprocess stderr).
- Coverage target ≥ 60% (MNT2).
