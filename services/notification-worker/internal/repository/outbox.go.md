# `services/notification-worker/internal/repository/outbox.go`

## Purpose
PostgreSQL data-access wrapper for `public.event_outbox` (`NOTF6`, `REL3`, `20261125000600_create_notifications.sql`) used for diagnostic inspection and safe, `SKIP LOCKED`-based outbox reading/relaying.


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
- Superseded for primary NATS relaying by `services/pkg/events/outbox.go` (`OutboxRelay`) and for notification persistence by `services/notification-worker/internal/repository/delivery_repo.go` (`DeliveryRepo`).
- Uses `db.Pool` (`WithReadTx`, `WithTx`, `MapPGError`) from `services/pkg/db/postgres.go`.
- Returns `events.EventEnvelope` defined in `services/pkg/events/nats.go` (matching JSON keys produced by `app_private.enqueue_workflow_event()`).
- Can be queried by `services/notification-worker/internal/worker/consumer.go` (strictly via read-only stale fallback `ListUnprocessedStatusEvents` when NATS is unreachable, relying on `public.notifications` `UNIQUE (user_id, event_id, kind)` and `public.email_deliveries` `UNIQUE NULLS NOT DISTINCT` for idempotency without mutating `delivered_at`).

## Endpoints / Logic Owned
*(Repository layer ; owns no HTTP routes directly; interacts with `public.event_outbox`.)*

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
- `public.event_outbox` (`id`, `topic`, `entity_id`, `payload`, `created_at`, `delivered_at`) ; read/update; rows are inserted exclusively by PostgreSQL trigger `app_private.enqueue_workflow_event()` (`20261125000600`).
- `public.notifications` (`event_id`) and `public.email_deliveries` (`event_id`) ; read-only `NOT EXISTS` check in `ListUnprocessedStatusEvents`.

## Error Handling
- Empty `eventIDs` passed to `MarkDelivered` short-circuits to `(0, nil)` without touching PostgreSQL.
- Rejects negative `staleAfter` (defaults to `30 * time.Second`) and normalizes `nil` `payload` bytes to `{}`.
- Wraps/maps transient PostgreSQL errors (`40001`, `40P01`) via `db.MapPGError(err)` so callers retry cleanly on the next `30s` sweep tick.

## Config / Env Vars
- None directly; receives `*db.Pool` configured via `DATABASE_URL` and `DB_STATEMENT_TIMEOUT` in `services/notification-worker/cmd/worker/main.go`.

## Test Notes
- Integration tests (`outbox_test.go` against disposable PostgreSQL 17.12 with migrations `20261125000100`–`20261125001200`):
  - Triggering a `resources.status` update inserts a `resource.status_changed` row in `public.event_outbox` with `delivered_at IS NULL`; `ListUndelivered(ctx, "resource.status_changed", 50)` returns it as an `events.EventEnvelope`.
  - `ListUnprocessedStatusEvents` never returns `resource.check_requested` rows and stops returning a `resource.status_changed` event as soon as a matching `public.notifications` row exists.
  - `MarkDelivered` is idempotent on repeat IDs and leaves `delivered_at` untouched for rows already delivered.
