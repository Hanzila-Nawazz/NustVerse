# `services/notification-worker/internal/repository/outbox.go`

## Purpose
PostgreSQL data-access wrapper for `public.event_outbox` (`NOTF6`, `REL3`, `20261125000600_create_notifications.sql`) used for diagnostic inspection and safe, `SKIP LOCKED`-based outbox reading/relaying.

**Architectural & Contradiction Reconciliation**:
- **Canonical architecture (`services/pkg/events/outbox.go`, `services/worker-notification/internal/repository/delivery_repo.go`, `services/notification-worker/cmd/main.go.md`)**:
  - In the consolidated blueprint:
    1. **State-producing services** (`services/resource`, `services/moderation-search`, and `services/worker-file-check`) own relaying `public.event_outbox` rows into NATS JetStream (`NUSTVERSE_EVENTS`) via `events.OutboxRelay` in **`services/pkg/events/outbox.go`**.
    2. **`worker-notification` / `notification-worker`** consumes `nustverse.resource.status_changed` directly from JetStream (`services/worker-notification/internal/consumer/event_handler.go`) and manages idempotent inbox writes + durable SMTP retries through **`services/worker-notification/internal/repository/delivery_repo.go`** (`DeliveryRepo` on `public.notifications` and `public.email_deliveries`).
  - **Critical invariant (`services/notification-worker/internal/worker/inbox.go.md`)**: Notification workers MUST NOT unilaterally mark `public.event_outbox.delivered_at` without publishing to NATS JetStream (and MUST NEVER touch `topic = 'resource.check_requested'` rows destined for `worker-file-check`). If `outbox.go` is retained inside `services/notification-worker/internal/repository/` as a fallback/inspection helper during module consolidation, its fallback reads MUST filter `topic = 'resource.status_changed'` and check whether notifications already exist in `public.notifications` (`NOT EXISTS ...` or idempotent `ON CONFLICT DO NOTHING`) without stealing `delivered_at` from `OutboxRelay` (or only mark `delivered_at` after publishing to JetStream via `events.Publisher`).
- **Fixes 4 contradictions from the earlier thin stub (`20261125000600_create_notifications.sql`)**:
  1. **Real table & column names (`public.event_outbox`, NOT `workflow_events`)**: Migration `20261125000600` defines `public.event_outbox` with columns **`id`**, **`topic`**, **`entity_id`**, **`payload`**, **`created_at`**, **`delivered_at`**, and partial index `event_outbox_pending_idx ON public.event_outbox(created_at, id) WHERE delivered_at IS NULL`.
  2. **Canonical envelope type (`events.EventEnvelope` in `services/pkg/events/nats.go`)**: Replaces non-existent `model.WorkflowEvent` with `events.EventEnvelope` (`EventID`, `Topic`, `EntityID`, `Payload`, `CreatedAt`) plus `OutboxRecord` preserving `DeliveredAt`.
  3. **Uses `services/pkg/db` (`*db.Pool`, `WithTx`, `WithReadTx`)**: Replaces bare `*pgxpool.Pool` queries.
  4. **Multi-replica safe locking (`FOR UPDATE SKIP LOCKED`)**: Batch relay queries use `FOR UPDATE SKIP LOCKED` on `event_outbox_pending_idx`, matching `services/pkg/events/outbox.go`.

## Imports
- `context`
- `encoding/json`
- `errors`
- `fmt`
- `time`
- `github.com/google/uuid`
- `github.com/jackc/pgx/v5`
- `github.com/nustverse/nustverse/services/pkg/db`
- `github.com/nustverse/nustverse/services/pkg/events`

## Exports
```go
package repository

type OutboxRecord struct {
	ID          uuid.UUID       `json:"id"`
	Topic       string          `json:"topic"`
	EntityID    uuid.UUID       `json:"entity_id"`
	Payload     json.RawMessage `json:"payload"`
	CreatedAt   time.Time       `json:"created_at"`
	DeliveredAt *time.Time      `json:"delivered_at,omitempty"`
}

type OutboxRepository interface {
	ListUndelivered(ctx context.Context, topic string, limit int) ([]events.EventEnvelope, error)
	ListUnprocessedStatusEvents(ctx context.Context, staleAfter time.Duration, limit int) ([]events.EventEnvelope, error)
	GetByID(ctx context.Context, eventID uuid.UUID) (OutboxRecord, bool, error)
	MarkDelivered(ctx context.Context, eventIDs []uuid.UUID) (int64, error)
	CountUndelivered(ctx context.Context) (int64, error)
}

type OutboxRepo struct {
	pool *db.Pool
}

func NewOutboxRepo(pool *db.Pool) *OutboxRepo
func (r *OutboxRepo) ListUndelivered(ctx context.Context, topic string, limit int) ([]events.EventEnvelope, error)
func (r *OutboxRepo) ListUnprocessedStatusEvents(ctx context.Context, staleAfter time.Duration, limit int) ([]events.EventEnvelope, error)
func (r *OutboxRepo) GetByID(ctx context.Context, eventID uuid.UUID) (OutboxRecord, bool, error)
func (r *OutboxRepo) MarkDelivered(ctx context.Context, eventIDs []uuid.UUID) (int64, error)
func (r *OutboxRepo) CountUndelivered(ctx context.Context) (int64, error)
```

## Connections to Other Files
- Superseded for primary NATS relaying by `services/pkg/events/outbox.go` (`OutboxRelay`) and for notification persistence by `services/worker-notification/internal/repository/delivery_repo.go` (`DeliveryRepo`).
- Uses `db.Pool` (`WithReadTx`, `WithTx`, `MapPGError`) from `services/pkg/db/postgres.go`.
- Returns `events.EventEnvelope` defined in `services/pkg/events/nats.go` (matching JSON keys produced by `app_private.enqueue_workflow_event()`).
- Can be queried by `services/notification-worker/internal/worker/consumer.go` (strictly via read-only stale fallback `ListUnprocessedStatusEvents` when NATS is unreachable, relying on `public.notifications` `UNIQUE (user_id, event_id, kind)` and `public.email_deliveries` `UNIQUE NULLS NOT DISTINCT` for idempotency without mutating `delivered_at`).

## Endpoints / Logic Owned
*(Repository layer — owns no HTTP routes directly; interacts with `public.event_outbox`.)*

- **`ListUndelivered` (`REL3`)**:
  - Clamps `limit` (`default 50`, `max 500`).
  - Executes inside `r.pool.WithReadTx`:
    ```sql
    SELECT id, topic, entity_id, payload, created_at
    FROM public.event_outbox
    WHERE delivered_at IS NULL
      AND ($1::text = '' OR topic = $1)
    ORDER BY created_at ASC, id ASC
    LIMIT $2
    ```
  - Uses partial index `event_outbox_pending_idx` (`20261125000600`).
- **`ListUnprocessedStatusEvents` (NATS-Outage Fallback for `notification-worker`, `NOTF6`)**:
  - Selects `topic = 'resource.status_changed'` rows older than `staleAfter` (e.g., `30s`, avoiding races with normal `OutboxRelay` + NATS delivery) that have not yet produced a row in `public.notifications` or `public.email_deliveries` for that `event_id`:
    ```sql
    SELECT o.id, o.topic, o.entity_id, o.payload, o.created_at
    FROM public.event_outbox o
    WHERE o.topic = 'resource.status_changed'
      AND o.created_at <= now() - $1::interval
      AND NOT EXISTS (SELECT 1 FROM public.notifications n WHERE n.event_id = o.id)
      AND NOT EXISTS (SELECT 1 FROM public.email_deliveries e WHERE e.event_id = o.id)
    ORDER BY o.created_at ASC, o.id ASC
    LIMIT $2
    ```
  - Allows `notification-worker` to catch up safely during prolonged NATS outages without touching `resource.check_requested` rows or falsely marking `delivered_at` before `OutboxRelay` publishes to JetStream.
- **`GetByID`**:
  - Inside `WithReadTx`, fetches full `OutboxRecord` (`id`, `topic`, `entity_id`, `payload`, `created_at`, `delivered_at`); returns `(OutboxRecord{}, false, nil)` on `pgx.ErrNoRows`.
- **`MarkDelivered`**:
  - Batch-updates `delivered_at` only for relay adapters that actually published to JetStream:
    ```sql
    UPDATE public.event_outbox
    SET delivered_at = now()
    WHERE id = ANY($1::uuid[]) AND delivered_at IS NULL
    ```
- **`CountUndelivered`**:
  - Executes `SELECT count(*) FROM public.event_outbox WHERE delivered_at IS NULL` for backlog monitoring.

## DB Tables & Columns Touched
- `public.event_outbox` (`id`, `topic`, `entity_id`, `payload`, `created_at`, `delivered_at`) — read/update; rows are inserted exclusively by PostgreSQL trigger `app_private.enqueue_workflow_event()` (`20261125000600`).
- `public.notifications` (`event_id`) and `public.email_deliveries` (`event_id`) — read-only `NOT EXISTS` check in `ListUnprocessedStatusEvents`.

## Error Handling
- Empty `eventIDs` passed to `MarkDelivered` short-circuits to `(0, nil)` without touching PostgreSQL.
- Rejects negative `staleAfter` (defaults to `30 * time.Second`) and normalizes `nil` `payload` bytes to `{}`.
- Wraps/maps transient PostgreSQL errors (`40001`, `40P01`) via `db.MapPGError(err)` so callers retry cleanly on the next `30s` sweep tick.

## Config / Env Vars
- None directly; receives `*db.Pool` configured via `DATABASE_URL` and `DB_STATEMENT_TIMEOUT` in `services/notification-worker/cmd/main.go`.

## Test Notes
- Integration tests (`outbox_test.go` against disposable PostgreSQL 17.12 with migrations `20261125000100`–`20261125001200`):
  - Triggering a `resources.status` update inserts a `resource.status_changed` row in `public.event_outbox` with `delivered_at IS NULL`; `ListUndelivered(ctx, "resource.status_changed", 50)` returns it as an `events.EventEnvelope`.
  - `ListUnprocessedStatusEvents` never returns `resource.check_requested` rows and stops returning a `resource.status_changed` event as soon as a matching `public.notifications` row exists.
  - `MarkDelivered` is idempotent on repeat IDs and leaves `delivered_at` untouched for rows already delivered.
