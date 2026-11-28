# `services/resource/internal/service/event.go`

## Purpose
Provides `services/resource`-scoped domain event helper contracts (`EventPublisher`, `NATSOutboxEventPublisher`, `NopEventPublisher`) bridging transactional PostgreSQL outbox notifications with NATS JetStream (`CHK1`, `NOTF1`, `NOTF4`, `NOTF6`, `REL3`, `20261125000600_create_notifications.sql`, `20261125000800_complete_workflow_helpers.sql`).


## Imports
- `context`
- `encoding/json`
- `errors`
- `fmt`
- `log/slog`
- `time`
- `github.com/google/uuid`
- `github.com/nustverse/nustverse/services/pkg/events`

## Exports
```go
package service

type CheckRequestedEvent struct {
	EventID    uuid.UUID
	CheckJobID uuid.UUID
	RevisionID uuid.UUID
	CreatedAt  time.Time
}

type StatusChangedEvent struct {
	EventID    uuid.UUID
	ResourceID uuid.UUID
	From       string
	To         string
	UploaderID uuid.UUID
	OfferingID *uuid.UUID
	RevisionID *uuid.UUID
	CreatedAt  time.Time
}

type EventPublisher interface {
	PublishCheckRequested(ctx context.Context, ev CheckRequestedEvent) error
	PublishStatusChanged(ctx context.Context, ev StatusChangedEvent) error
}

type NATSEventPublisher struct {
	pub    events.Publisher
	logger *slog.Logger
}

type NopEventPublisher struct{}

func NewNATSEventPublisher(pub events.Publisher, logger *slog.Logger) *NATSEventPublisher
func (p *NATSEventPublisher) PublishCheckRequested(ctx context.Context, ev CheckRequestedEvent) error
func (p *NATSEventPublisher) PublishStatusChanged(ctx context.Context, ev StatusChangedEvent) error

func NewNopEventPublisher() *NopEventPublisher
func (p *NopEventPublisher) PublishCheckRequested(ctx context.Context, ev CheckRequestedEvent) error
func (p *NopEventPublisher) PublishStatusChanged(ctx context.Context, ev StatusChangedEvent) error
```

Internal helpers:
```go
func buildEnvelope(eventID uuid.UUID, topic string, entityID uuid.UUID, payload any, createdAt time.Time) (events.EventEnvelope, error)
```

## Connections to Other Files
- Delegates publishing and JetStream deduplication (`WithMsgID`) to `events.Publisher` (`*events.Client`) in `services/pkg/events/nats.go`.
- Mirrors exact envelope and payload structures relayed asynchronously from `public.event_outbox` by `events.OutboxRelay` in `services/pkg/events/outbox.go` (started in `services/resource/cmd/server/main.go`).
- Consumed optionally by `services/resource/internal/service/upload_service.go` (or omitted in favor of pure DB triggers + `OutboxRelay` in `services/resource/cmd/server/main.go`).
- Produced `nustverse.resource.check_requested` envelopes are consumed by `services/file-check-worker/internal/consumer/job_runner.go` (`durable: "file-check-worker"`).
- Produced `nustverse.resource.status_changed` envelopes are consumed by `services/notification-worker/internal/consumer/event_handler.go` (`durable: "notification-worker"`).
- Matches NATS stream/subject definitions in `infra/nats/nats.conf` and `infra/nats/nats.conf`.

## Endpoints / Logic Owned
*(Service helper package ; exposes no HTTP routes directly.)*
- **`PublishCheckRequested`**:
  - Validates `ev.EventID != uuid.Nil`, `ev.CheckJobID != uuid.Nil`, and `ev.RevisionID != uuid.Nil`.
  - Marshals `events.ResourceCheckRequestedPayload{RevisionID: ev.RevisionID}` and calls `p.pub.Publish(ctx, env)` with:
    - `Topic`: `events.TopicResourceCheckRequested` (`"resource.check_requested"`, published to `nustverse.resource.check_requested`)
    - `EntityID`: `ev.CheckJobID`
    - `EventID`: `ev.EventID` (passed as `Nats-Msg-Id` header for JetStream deduplication)
  - Canonical JSON envelope on wire:
    ```json
    {
      "event_id": "uuid",
      "topic": "resource.check_requested",
      "entity_id": "check-job-uuid",
      "payload": { "revision_id": "revision-uuid" },
      "created_at": "2026-11-28T12:00:00Z"
    }
    ```
- **`PublishStatusChanged`**:
  - Validates `ev.EventID != uuid.Nil`, `ev.ResourceID != uuid.Nil`, `ev.UploaderID != uuid.Nil`, and non-empty `ev.From`/`ev.To`.
  - Marshals `events.ResourceStatusChangedPayload{From: ev.From, To: ev.To, UploaderID: ev.UploaderID, OfferingID: ev.OfferingID, RevisionID: ev.RevisionID}` and calls `p.pub.Publish(ctx, env)` with `Topic: events.TopicResourceStatusChanged` (`"resource.status_changed"`, published to `nustverse.resource.status_changed`) and `EntityID: ev.ResourceID`.
- **Canonical Outbox Compatibility**:
  - When `OutboxRelay` handles durability (recommended), callers simply let PostgreSQL triggers write `public.event_outbox`; if `NATSEventPublisher` is additionally called as a low-latency nudge using the persisted `event_outbox.id` as `EventID`, JetStream's `2m` duplicate window and worker DB idempotency prevent double-processing.

## DB Tables & Columns Touched
- None directly from Go in this file; mirrors rows inserted by `app_private.enqueue_workflow_event()` into:
  - `public.event_outbox` (`id`, `topic`, `entity_id`, `payload`, `created_at`, `delivered_at`)
  - Triggered by `public.file_check_jobs` (`id`, `revision_id`) and `public.resources` (`id`, `status`, `uploader_id`, `offering_id`, `current_revision_id`).

## Error Handling
- Invalid/nil UUIDs or empty topic/status inputs return a validation error before calling `events.Publisher`.
- When `p.pub == nil` (e.g., `NewNATSEventPublisher(nil, logger)` or `NopEventPublisher`), methods log a warning/debug notice and return `nil` or delegate cleanly without panicking.
- NATS publish errors after DB commit do **not** roll back or fail an already-committed HTTP `202 Accepted` submission (`Submit`): errors are logged (`event_id`, `topic`, `entity_id`) and `events.OutboxRelay` (`public.event_outbox`) guarantees eventual delivery (`REL3`).

## Config / Env Vars
- None directly; uses `events.Client` configured via `NATS_URL`, `NATS_STREAM_NAME` (`NUSTVERSE_EVENTS`), `NATS_SUBJECT_PREFIX` (`nustverse`), and `NATS_CONNECT_TIMEOUT` in `services/resource/cmd/server/main.go`.

## Test Notes
- Unit tests (`event_test.go`) with mock `events.Publisher`:
  - `PublishCheckRequested` rejects `uuid.Nil` `EventID`/`CheckJobID`/`RevisionID`, emits `Topic == "resource.check_requested"`, `EntityID == CheckJobID`, and JSON payload `{"revision_id": "..."}` with no `storage_keys` leaked (`CHK7`).
  - `PublishStatusChanged` emits `Topic == "resource.status_changed"`, `EntityID == ResourceID`, and payload keys `from`, `to`, `uploader_id`, `offering_id`, `revision_id` matching `app_private.enqueue_workflow_event()`.
  - `NopEventPublisher` satisfies `EventPublisher` and returns `nil` cleanly in isolated handler/service tests.
