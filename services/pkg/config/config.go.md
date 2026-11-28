# `pkg/config/config.go`

**Purpose**: Loads and validates all shared environment variables that every service or worker needs. Each service composes this with its own additional config struct.

## Exported struct

```go
type Base struct {
    Env         string        // "development" | "production"
    LogLevel    string        // "debug" | "info" | "warn" | "error"
    DatabaseURL string        // postgres session-pooler DSN (sslmode=require)
    JWTSecret   string        // Supabase JWT secret for HS256 verification
    NATSUrl     string        // "nats://nats:4222"
    MinIOEndpoint   string    // "minio:9000"
    MinIOAccessKey  string
    MinIOSecretKey  string
    MinIOUseSSL     bool
}
```

## Functions

### `LoadBase() (*Base, error)`
Reads every field from environment variables using `os.LookupEnv`. Returns a descriptive error listing **all** missing or invalid fields (not just the first) so engineers don't play whack-a-mole fixing env on startup.

## Validation rules
- `DatabaseURL` must start with `postgresql://` and contain `sslmode=require`.
- `JWTSecret` must be non-empty.
- `Env` defaults to `"development"` when unset.
- `LogLevel` defaults to `"info"`.

## Notes
- Secrets are **never logged**—only their presence is confirmed.
- Each service's own `internal/config/config.go` embeds `Base` and extends it.
