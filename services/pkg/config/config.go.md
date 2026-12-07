# `services/pkg/config/config.go`

## Purpose and exports
Standard-library-only worker config; no network or process exit. Retain the following shared structs used
by db/events/storage/scanner/mailer. Server fields describe internal probes/logging only, not application routes.
Unused fields may stay zero. Only file-check-worker and notification-worker are accepted serviceName values.

```go
package config

type Config struct {
    Server ServerConfig
    Database DatabaseConfig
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
}
func Load(serviceName string) (Config, error)
func (c Config) Validate(serviceName string) error
func (c Config) Redacted() map[string]any
func (c ServerConfig) Addr() string
```

## Mapping, defaults and validation
infra/.env.example.md is authoritative: Database fields map DATABASE_URL, DB_REQUIRE_TLS, DB_MAX_CONNS(4),
DB_MIN_CONNS(0), DB_STATEMENT_TIMEOUT(5s). Server maps APP_ENV(local), LOG_LEVEL(info), HOST(0.0.0.0),
PORT(8080), SHUTDOWN_TIMEOUT(30s); no public routing, CORS or trust-proxy middleware required.
NATS maps NATS_URL, NATS_STREAM_NAME(NUSTVERSE_EVENTS), NATS_SUBJECT_PREFIX(nustverse),
NATS_CONNECT_TIMEOUT(5s), OUTBOX_POLL_INTERVAL(500ms), OUTBOX_BATCH_SIZE(50,1..500).
Storage maps STORAGE_PROVIDER(minio), STORAGE_ENDPOINT, STORAGE_REGION(us-east-1), STORAGE_USE_SSL,
STORAGE_ACCESS_KEY, STORAGE_SECRET_KEY, STORAGE_QUARANTINE_BUCKET(quarantine), STORAGE_CLEAN_BUCKET(resources).
Only scanner needs Storage and ClamAV: CLAMAV_ADDR, CLAMAV_DIAL_TIMEOUT(5s), CLAMAV_SCAN_TIMEOUT(90s),
CLAMAV_CHUNK_SIZE(65536,4096..1048576). No worker issues presigned URLs; unused PublicEndpoint/TTL fields zero.
Only notification needs SMTP: SMTP_HOST, SMTP_PORT(1025 local,587 otherwise), SMTP_USER, SMTP_PASS,
SMTP_USE_TLS, SMTP_FROM_ADDR, SMTP_FROM_NAME(NustVerse). No UI base URL/deep links in this phase.
Require Database/NATS both workers, storage/ClamAV only scanner, SMTP only notification; reject invalid
pool bounds, durations, bucket equality, unknown provider, wildcard NATS prefixes, bad sender or TLS config.
Use separate restricted worker credentials, no Supabase JWT/anon/service-role key. TLS verified outside local;
APP_ENV validated local/staging/production. Redacted never prints DSNs/passwords/keys; errors name fields only.
Tests: minimum config each worker, defaults, unused-group isolation, all parsing/bounds, TLS and redaction.

A worker-only executable env template also lives at services/pkg/.env.example; it keeps probe
PORT=8080 distinct from the future Next API PORT=3000. Load reads process env only, never dotenv.
Staging/production require verified PostgreSQL TLS, a tls:// NATS URL, scanner storage TLS and
notification SMTP TLS. SMTP TLS defaults on outside local; credentials must be paired.
