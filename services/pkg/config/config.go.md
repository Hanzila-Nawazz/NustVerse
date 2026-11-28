# `services/pkg/config/config.go`

## Purpose and exports
One standard-library-only configuration contract for all six Go modules. Imports:
errors, fmt, log/slog, net, net/mail, net/url, os, strconv, strings, time.
Never exits or connects to services. Startup callers handle returned errors.

```go
package config

type Config struct {
    Server ServerConfig
    Database DatabaseConfig
    Auth AuthConfig
    Redis RedisConfig
    NATS NATSConfig
    Storage StorageConfig
    ClamAV ClamAVConfig
    SMTP SMTPConfig
}
type ServerConfig struct {
    Env string
    LogLevel string
    Host string
    Port string
    CORSAllowedOrigins []string
    TrustProxy bool
    ReadTimeout time.Duration
    WriteTimeout time.Duration
    ShutdownTimeout time.Duration
}
type DatabaseConfig struct {
    URL string
    RequireTLS bool
    MaxConns int32
    MinConns int32
    StatementTimeout time.Duration
}
type AuthConfig struct {
    URL string
    JWKSURL string
    Issuer string
    Audience string
    JWTSecret string
    AuthHookSecret string
    JWKSCacheTTL time.Duration
    StatusCacheTTL time.Duration
}
type RedisConfig struct {
    Addr string
    Password string
    DB int
    UseTLS bool
    KeyPrefix string
    RateLimitRPM int
}
type NATSConfig struct {
    URL string
    StreamName string
    SubjectPrefix string
    ConnectTimeout time.Duration
    OutboxPollInterval time.Duration
    OutboxBatchSize int
}
type StorageConfig struct {
    Provider string
    Endpoint string
    PublicEndpoint string
    Region string
    UseSSL bool
    AccessKeyID string
    SecretAccessKey string
    QuarantineBucket string
    CleanBucket string
    UploadURLTTL time.Duration
    DownloadURLTTL time.Duration
}
type ClamAVConfig struct {
    Addr string
    DialTimeout time.Duration
    ScanTimeout time.Duration
    ChunkSize int
}
type SMTPConfig struct {
    Host string
    Port int
    Username string
    Password string
    UseTLS bool
    FromAddress string
    FromName string
    AppBaseURL string
}
func Load(serviceName string) (Config, error)
func (c Config) Validate(serviceName string) error
func (c Config) Redacted() map[string]any
func (c ServerConfig) Addr() string
```

## Environment mapping
`infra/.env.example.md` owns the example values. These names are exact, with no
legacy aliases. Nested fields are not duplicated as Base, AppEnv or LogLevel.

| Struct | Field to environment variable (default) |
| --- | --- |
| Server | Env: APP_ENV (local); LogLevel: LOG_LEVEL (info); Host: HOST (0.0.0.0); Port: PORT, then service-specific IC_PORT/RS_PORT/MS_PORT (8081/8082/8083); CORSAllowedOrigins: CORS_ALLOWED_ORIGINS; TrustProxy: TRUST_PROXY (true); ReadTimeout: READ_TIMEOUT (15s); WriteTimeout: WRITE_TIMEOUT (30s); ShutdownTimeout: SHUTDOWN_TIMEOUT (15s APIs, 30s workers) |
| Database | URL: DATABASE_URL (required); RequireTLS: DB_REQUIRE_TLS (false locally, true otherwise); MaxConns: DB_MAX_CONNS (20); MinConns: DB_MIN_CONNS (2); StatementTimeout: DB_STATEMENT_TIMEOUT (5s) |
| Auth | URL: SUPABASE_URL; JWKSURL: SUPABASE_JWKS_URL (derive from URL only if omitted); Issuer: SUPABASE_JWT_ISSUER; Audience: SUPABASE_JWT_AUDIENCE (authenticated); JWTSecret: SUPABASE_JWT_SECRET; AuthHookSecret: SUPABASE_AUTH_HOOK_SECRET; JWKSCacheTTL: JWKS_CACHE_TTL (15m); StatusCacheTTL: STATUS_CACHE_TTL (15s) |
| Redis | Addr: REDIS_ADDR; Password: REDIS_PASSWORD; DB: REDIS_DB (0); UseTLS: REDIS_TLS (false locally); KeyPrefix: REDIS_KEY_PREFIX (nustverse); RateLimitRPM: RATE_LIMIT_RPM (120) |
| NATS | URL: NATS_URL; StreamName: NATS_STREAM_NAME (NUSTVERSE_EVENTS); SubjectPrefix: NATS_SUBJECT_PREFIX (nustverse); ConnectTimeout: NATS_CONNECT_TIMEOUT (5s); OutboxPollInterval: OUTBOX_POLL_INTERVAL (500ms); OutboxBatchSize: OUTBOX_BATCH_SIZE (50) |
| Storage | Provider: STORAGE_PROVIDER (minio); Endpoint: STORAGE_ENDPOINT; PublicEndpoint: STORAGE_PUBLIC_ENDPOINT; Region: STORAGE_REGION (us-east-1); UseSSL: STORAGE_USE_SSL (false locally, true otherwise); AccessKeyID: STORAGE_ACCESS_KEY; SecretAccessKey: STORAGE_SECRET_KEY; QuarantineBucket: STORAGE_QUARANTINE_BUCKET (quarantine); CleanBucket: STORAGE_CLEAN_BUCKET (resources); UploadURLTTL: UPLOAD_URL_TTL (10m); DownloadURLTTL: DOWNLOAD_URL_TTL (5m) |
| ClamAV | Addr: CLAMAV_ADDR (clamav:3310); DialTimeout: CLAMAV_DIAL_TIMEOUT (5s); ScanTimeout: CLAMAV_SCAN_TIMEOUT (90s); ChunkSize: CLAMAV_CHUNK_SIZE (65536) |
| SMTP | Host: SMTP_HOST; Port: SMTP_PORT (587); Username: SMTP_USER; Password: SMTP_PASS; UseTLS: SMTP_USE_TLS (true except local Mailpit); FromAddress: SMTP_FROM_ADDR; FromName: SMTP_FROM_NAME (NustVerse); AppBaseURL: APP_BASE_URL (http://127.0.0.1:3000 locally) |

## Validation and ownership
- Accept only identity-catalogue, resource, moderation-search, file-check-worker and
  notification-worker. APP_ENV is local, staging or production; LOG_LEVEL is debug,
  info, warn or error. Addr uses net.JoinHostPort. Ports are 1..65535.
- Every process needs Database. Only HTTP APIs need Auth and Redis.
  Only identity-catalogue needs AuthHookSecret. resource, moderation-search and both
  workers need NATS. resource, moderation-search and file-check-worker need Storage.
  Only file-check-worker needs ClamAV; only notification-worker needs SMTP.
  Unused groups remain zero and do not require unrelated secrets.
- DATABASE_URL accepts postgres:// or postgresql://. RequireTLS must be true in
  staging/production and the DSN must enforce require, verify-ca or verify-full.
  Local Docker permits sslmode=disable. Credentials must use a separately approved
  restricted role. Current migrations do not create or grant that role.
- Auth requires a nonempty issuer, audience, and at least one verification source:
  JWKSURL or local HS256 JWTSecret. JWKS uses HTTPS outside local mode.
  No SUPABASE_SERVICE_ROLE_KEY. Cache TTL minima are 30s JWKS and 1s status.
- Pool bounds: 0 <= MinConns <= MaxConns, MaxConns > 0. Durations must be positive.
  Redis requires a valid host:port and TLS outside local mode, DB >= 0 and RPM > 0.
- NATS validates stream/prefix tokens, forbids wildcards in prefix, batch 1..500.
  Subjects are derived from SubjectPrefix, not separately hardcoded by workers.
- Storage provider is minio or azure_blob. Require keys and distinct private
  quarantine/clean containers. TTLs: 0 < upload <= 10m; 0 < download <= 5m.
  Azure uses STORAGE_ACCESS_KEY as account name and STORAGE_SECRET_KEY as account key.
- SMTP requires valid host, port, sender address and APP_BASE_URL. Outside local mode
  require credentials, TLS and HTTPS app links. Local Mailpit is mailpit:1025 with
  no credentials and SMTP_USE_TLS=false. Never silently accept an invalid SMTP port.
- errors.Join collects invalid fields by name without including their values.
  Redacted masks every DSN userinfo, token, hook secret, password and storage key.

## Test notes
Unit tests cover each service's minimum config, default ports, unused-group isolation,
invalid ints/bools/durations/URLs, TLS rules, missing Auth key sources, invalid provider,
shared bucket names, TTL bounds and redaction. No network calls in config tests.
Worker-specific limits and digest settings are specified in their cmd/worker/main.go
and consumer/scheduler blueprints; their existing test notes remain mandatory.
