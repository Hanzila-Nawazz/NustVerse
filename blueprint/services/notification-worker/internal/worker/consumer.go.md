# Blueprint: `services/notification-worker/internal/worker/consumer.go`

## Purpose

The **NATS JetStream consumer** for the notification worker. This file contains the
long-running goroutine that subscribes to the `resource.status_changed` and
`resource.check_requested` subjects (published into the `NUSTVERSE` stream by the
resource service), dispatches each event to the appropriate in-process handler
(inbox notification or email delivery), and acknowledges or negatively acknowledges
(NAK) messages based on the outcome.

This is the fan-out entry point for the notification pipeline:
- State-change events (`resource.status_changed`) trigger **uploader in-app
  notifications** (via `services/notification-worker/internal/worker/inbox.go`) and
  **rejection / change-request emails** (via
  `services/notification-worker/internal/worker/mailer.go`).
- Digest scheduling is handled by a separate ticker goroutine
  (`services/notification-worker/internal/worker/mailer.go`), not by NATS events.

Idempotency is enforced at the database layer: the `notifications` table has a
`UNIQUE (user_id, event_id, kind)` constraint, and `email_deliveries` has a
`UNIQUE NULLS NOT DISTINCT (user_id, kind, event_id, digest_date)` constraint
(migration `20261125000600_create_notifications.sql`).

---

## Package

```go
package worker
```

---

## Imports

```go
import (
    "context"
    "encoding/json"
    "log/slog"
    "time"

    "github.com/nats-io/nats.go"
    "github.com/nats-io/nats.go/jetstream"

    "github.com/nustverse/services/pkg/db"      // services/pkg/db/pool.go
    "github.com/nustverse/notification-worker/internal/repository" // internal repo
    "github.com/nustverse/notification-worker/internal/worker"     // inbox.go, mailer.go
)
```

---

## Exports

```go
// Consumer subscribes to NATS JetStream and dispatches notification events.
type Consumer struct {
    js         jetstream.JetStream
    pool       db.Pool                             // *pgxpool.Pool; bypasses RLS
    inbox      *InboxWorker                        // worker/inbox.go
    mailer     *Mailer                             // worker/mailer.go
    logger     *slog.Logger
}

// NewConsumer constructs a Consumer, creates or attaches to the durable JetStream
// consumer named "notification-worker", and returns it ready to run.
//
//   - js:     a live jetstream.JetStream context (from services/pkg/nats/client.go)
//   - pool:   service-role PostgreSQL pool for idempotency checks and inbox writes
//   - inbox:  InboxWorker from worker/inbox.go
//   - mailer: Mailer from worker/mailer.go
func NewConsumer(
    js jetstream.JetStream,
    pool db.Pool,
    inbox *InboxWorker,
    mailer *Mailer,
    logger *slog.Logger,
) (*Consumer, error)

// Run blocks, pulling messages from JetStream until ctx is cancelled.
// Call in a dedicated goroutine from main().
func (c *Consumer) Run(ctx context.Context)
```

---

## JetStream configuration

```go
// Stream: "NUSTVERSE"  (created by the resource service or infra bootstrap)
// Subjects consumed:
//   - "resource.status_changed"    (payload: ResourceStatusChangedEvent)
//   - "resource.check_requested"   (not currently dispatched to notifications; logged and ACKed)
//
// Consumer type: Durable push or pull consumer
//   Name:              "notification-worker"
//   DeliverPolicy:     DeliverAllPolicy
//   AckPolicy:         AckExplicitPolicy
//   MaxDeliver:        5         // NAK up to 5 times then discard
//   AckWait:           30s       // time allowed for handler to ACK before redeliver
//   FilterSubjects:    ["resource.status_changed"]
```

---

## Event payloads

```go
// ResourceStatusChangedEvent mirrors the jsonb payload written by
// app_private.enqueue_workflow_event() in migration 20261125000600.
type ResourceStatusChangedEvent struct {
    From       string `json:"from"`        // previous status
    To         string `json:"to"`          // new status
    UploaderID string `json:"uploader_id"` // profiles.id (UUID)
    OfferingID string `json:"offering_id"` // course_offerings.id (UUID)
    RevisionID string `json:"revision_id"` // resource_revisions.id (UUID)
}
```

---

## `Run()` logic

```go
func (c *Consumer) Run(ctx context.Context) {
    for {
        // Pull one message at a time; block up to 5 s waiting for one.
        msgs, err := c.consumer.Fetch(1, jetstream.FetchMaxWait(5*time.Second))
        if err != nil {
            if ctx.Err() != nil {
                return // context cancelled; clean shutdown
            }
            if errors.Is(err, nats.ErrTimeout) {
                continue // no messages; loop
            }
            c.logger.Error("fetch error", "err", err)
            continue
        }

        for msg := range msgs.Messages() {
            c.handle(ctx, msg)
        }
    }
}

func (c *Consumer) handle(ctx context.Context, msg jetstream.Msg) {
    subject := msg.Subject()
    meta, _ := msg.Metadata()
    c.logger.Info("notification event received", "subject", subject,
        "stream_seq", meta.Sequence.Stream)

    switch subject {
    case "resource.status_changed":
        var evt ResourceStatusChangedEvent
        if err := json.Unmarshal(msg.Data(), &evt); err != nil {
            c.logger.Error("invalid payload", "subject", subject, "err", err)
            _ = msg.Term() // malformed; do not redeliver
            return
        }
        if err := c.dispatchStatusChange(ctx, msg, evt); err != nil {
            c.logger.Error("dispatch failed", "subject", subject, "err", err,
                "deliveries", meta.NumDelivered)
            _ = msg.NakWithDelay(backoff(meta.NumDelivered))
            return
        }
        _ = msg.Ack()

    default:
        // Unknown subject — ACK to avoid redelivery of unroutable messages.
        c.logger.Warn("unknown subject; acking", "subject", subject)
        _ = msg.Ack()
    }
}
```

---

## Dispatch logic

```go
// dispatchStatusChange fans out a status-change event to inbox and mailer.
func (c *Consumer) dispatchStatusChange(
    ctx context.Context,
    msg jetstream.Msg,
    evt ResourceStatusChangedEvent,
) error {
    // 1. Write in-app inbox notification (idempotent via DB UNIQUE constraint).
    if err := c.inbox.Notify(ctx, evt); err != nil {
        return fmt.Errorf("inbox: %w", err)
    }

    // 2. Queue email for rejection or changes_requested (NOTF1–2).
    if evt.To == "rejected" || evt.To == "changes_requested" {
        if err := c.mailer.QueueEmail(ctx, evt); err != nil {
            return fmt.Errorf("mailer: %w", err)
        }
    }

    return nil
}

// backoff returns exponential wait durations for NAK redelivery.
// Deliveries: 1→5s, 2→15s, 3→30s, 4→60s, 5→120s.
func backoff(deliveries uint64) time.Duration {
    base := []time.Duration{5, 15, 30, 60, 120}
    idx := int(deliveries) - 1
    if idx < 0 { idx = 0 }
    if idx >= len(base) { idx = len(base) - 1 }
    return base[idx] * time.Second
}
```

---

## Connections to other files

| File | Relationship |
|---|---|
| `services/notification-worker/cmd/main.go` | Constructs `NewConsumer(...)` and calls `go consumer.Run(ctx)` |
| `services/notification-worker/internal/worker/inbox.go` | `InboxWorker.Notify(ctx, evt)` — writes to `notifications` table |
| `services/notification-worker/internal/worker/mailer.go` | `Mailer.QueueEmail(ctx, evt)` — inserts into `email_deliveries`; also owns the digest ticker |
| `services/notification-worker/internal/repository/notification.go` | Repository used by InboxWorker for `notifications` and `event_outbox` |
| `services/notification-worker/internal/repository/outbox.go` | Marks `event_outbox.delivered_at` after successful dispatch |
| `services/pkg/nats/client.go` | Provides the `jetstream.JetStream` context passed to `NewConsumer` |
| `services/pkg/db/pool.go` | Provides the `*pgxpool.Pool` for idempotent DB writes |
| `services/notification-worker/internal/config/config.go` | Config is read in `cmd/main.go` and passed down |
| `services/notification-worker/go.mod` | Module: `github.com/nustverse/notification-worker` |

---

## DB tables / columns touched

| Table | Columns | Operation |
|---|---|---|
| `event_outbox` | `id`, `topic`, `entity_id`, `payload`, `delivered_at` | UPDATE `delivered_at = now()` after fan-out |
| `notifications` | `user_id`, `event_id`, `kind`, `created_at` | INSERT (idempotent via UNIQUE constraint) |
| `email_deliveries` | `user_id`, `event_id`, `kind`, `available_at` | INSERT (idempotent via UNIQUE NULLS NOT DISTINCT) |
| `notification_preferences` | `user_id`, `email_enabled` | SELECT — skip email if opt-out |

(All via service-role pool; RLS bypassed at connection level as approved.)

---

## Error handling

| Scenario | Behaviour |
|---|---|
| Malformed JSON payload | `msg.Term()` — message discarded, never redelivered |
| `InboxWorker.Notify` returns a DB unique-violation error | Treat as success (already processed); `msg.Ack()` |
| Transient DB / NATS error | `msg.NakWithDelay(backoff(n))` — exponential retry up to MaxDeliver (5) |
| Context cancelled (shutdown) | Loop exits cleanly; in-flight message is NAKed by JetStream after `AckWait` expires |
| Unknown subject | `msg.Ack()` — logged as a warning; avoids stuck consumer |

---

## Config / env vars

Consumed indirectly via `services/pkg/config/config.go` — specifically:

| Variable | Used for |
|---|---|
| `NATS_URL` | JetStream connection URL |
| `DATABASE_URL` | PostgreSQL service-role DSN |
| `LOG_LEVEL` | Structured log verbosity |

---

## Test notes

- **Unit — happy path**: mock `InboxWorker` and `Mailer`; deliver a `resource.status_changed`
  message with `"to": "published"`; assert `Ack()` called, `Notify` called, `QueueEmail` NOT
  called (only rejection/change events trigger email).
- **Unit — email trigger**: deliver event with `"to": "rejected"`; assert both `Notify` and
  `QueueEmail` are called.
- **Unit — malformed JSON**: deliver garbage bytes; assert `Term()` called, no DB writes.
- **Unit — transient error**: `InboxWorker.Notify` returns a transient error on first call;
  assert `NakWithDelay` called with the correct backoff duration.
- **Unit — idempotency**: `InboxWorker.Notify` returns a unique-constraint error (pg errcode
  `23505`); assert the consumer treats it as a success and calls `Ack()`.
- **Integration**: run against a local NATS + PostgreSQL; publish a `resource.status_changed`
  event; assert a row appears in `notifications` and that `event_outbox.delivered_at` is set.
- **Shutdown**: cancel `ctx`; assert `Run()` returns within 10 s.
- Coverage target ≥ 60% (MNT2).
