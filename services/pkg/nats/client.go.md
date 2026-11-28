# `services/pkg/nats/client.go`

## Purpose
Legacy/compatibility NATS JetStream connection wrapper in `services/pkg/nats`, superseded by the canonical eventing package `services/pkg/events/nats.go` (`package events`) and transactional outbox relay `services/pkg/events/outbox.go` (`CHK1`, `NOTF6`, `REL3`, `PROJECT_CONTEXT.md`). Manages JetStream connectivity, stream provisioning, deduplicated publishing, and durable pull consumption.


## Imports
- `context`
- `log/slog`
- `github.com/nustverse/nustverse/services/pkg/config`
- `github.com/nustverse/nustverse/services/pkg/events`

## Exports
If kept as a thin compatibility wrapper over `services/pkg/events/nats.go` during migration:
```go
package nats

type Client = events.Client
type ConsumerConfig = events.ConsumerConfig
type EventEnvelope = events.EventEnvelope

func Connect(ctx context.Context, cfg config.NATSConfig, logger *slog.Logger) (*events.Client, error)
func EnsureStreams(ctx context.Context, client *events.Client) error
func Close(client *events.Client)
```
*(Canonical interface owned by `services/pkg/events/nats.go`: `NewClient`, `Close`, `Ping`, `EnsureStream`, `SubjectForTopic`, `Publish`, `EnsurePullConsumer`, `ConsumeLoop`, `TopicResourceStatusChanged`, `TopicResourceCheckRequested`, `ErrInvalidTopic`, `ErrPoisonMessage`.)*

## Connections to Other Files
- **Delegates directly to**: `services/pkg/events/nats.go` (`Client`, `NewClient`, `EnsureStream`, `Close`).
- **Configured via**: `config.NATSConfig` in `services/pkg/config/config.go` (`NATS_URL`, `NATS_STREAM_NAME`, `NATS_SUBJECT_PREFIX`, `NATS_CONNECT_TIMEOUT`).
- **Paired with**:
  - `services/pkg/events/outbox.go` (`OutboxRelay` publishing from `public.event_outbox` in `services/resource`, `services/moderation-search`, and `services/file-check-worker`).
  - `services/file-check-worker/internal/consumer/job_runner.go` (`durable: "file-check-worker"` on `nustverse.resource.check_requested`).
  - `services/notification-worker/internal/consumer/event_handler.go` (`durable: "notification-worker"` on `nustverse.resource.status_changed`).
  - `infra/nats/nats.conf` and `infra/nats/nats.conf`.

## Endpoints / Logic Owned
*(Shared library package ; exposes no HTTP routes directly.)*
- **`Connect(ctx, cfg, logger)`**:
  - Delegates to `events.NewClient(ctx, cfg, logger)` (connects with `nats.MaxReconnects(-1)`, `nats.ReconnectWait(time.Second)`, `nats.Timeout(cfg.ConnectTimeout)` and `slog` disconnect/reconnect hooks) and calls `EnsureStreams(ctx, client)`.
- **`EnsureStreams(ctx, client)`**:
  - Calls `client.EnsureStream(ctx)` to idempotently create/update `NUSTVERSE_EVENTS`:
    - `Subjects`: `[]string{cfg.SubjectPrefix + ".>"}` (`nustverse.>`)
    - `Retention`: `jetstream.LimitsPolicy`
    - `Storage`: `jetstream.FileStorage`
    - `MaxAge`: `7 * 24 * time.Hour`
    - `Duplicates`: `2 * time.Minute`
- **`Close(client)`**:
  - Nil-safe wrapper calling `client.Close()` (drains in-flight messages and closes `*nats.Conn` during graceful shutdown).

## DB Tables & Columns Touched
- None directly; transports `EventEnvelope` records originating from `public.event_outbox` (`id`, `topic`, `entity_id`, `payload`, `created_at`, `delivered_at`) defined in `supabase/migrations/20261125000600_create_notifications.sql`.

## Error Handling
- Connection, JetStream context initialization, or stream provisioning failures return wrapped errors at startup so services/workers fail fast (`exit 1`) without leaking `NATS_URL` auth tokens (`SEC8`).
- Runtime disconnects trigger automatic infinite reconnect (`MaxReconnects(-1)`) logged via `slog.Warn`; downstream publish failures are buffered durably in `public.event_outbox` by `OutboxRelay` (`REL3`).

## Config / Env Vars
- `NATS_URL` (e.g., `nats://nats:4222`, required by `resource`, `moderation-search`, `file-check-worker`, `notification-worker`)
- `NATS_STREAM_NAME` (default `NUSTVERSE_EVENTS`)
- `NATS_SUBJECT_PREFIX` (default `nustverse`)
- `NATS_CONNECT_TIMEOUT` (default `5s`)

## Test Notes
- Unit tests (`client_test.go` / `services/pkg/events/nats_test.go`):
  - `Close(nil)` is a safe no-op.
  - `Connect` + `EnsureStreams` against embedded/container NATS JetStream creates `NUSTVERSE_EVENTS` with `LimitsPolicy`, `FileStorage`, `nustverse.>` subjects, and `2m` duplicate window; calling `EnsureStreams` twice is idempotent.
  - Duplicate `Publish` with the same `EventID` (`Nats-Msg-Id`) is deduplicated by JetStream.
