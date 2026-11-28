# `notification-worker/internal/worker/consumer.go`

**Purpose**: NATS JetStream consumer that processes outbox events and creates notification inbox entries + sends emails.

## Supported event types (from `workflow_events` outbox / `notification.>` subject)

| Subject | Trigger | Action |
|---|---|---|
| `notification.upload.state_changed` | Resource state changed | Inbox entry for uploader + email if opt-in (NOTF1) |
| `notification.upload.rejected` | Resource rejected | Inbox + rejection email with reason (NOTF2) |
| `notification.upload.changes_requested` | Changes requested | Inbox + email with reason (NOTF2) |
| `notification.moderation.new_pending` | New resource in queue | Moderator queue notification (NOTF3) |
| `notification.moderation.daily_summary` | Cron-triggered | Daily moderator digest email (NOTF3) |
| `notification.course.new_resource` | Resource published | Inbox for course followers (NOTF4) |

## Processing per message
1. Unmarshal event payload.
2. Check `delivery_key` in `notification_deliveries` table—skip if already processed (idempotency, NOTF1).
3. Call `inboxRepo.CreateInboxEntry` for each recipient.
4. If email opt-in (`notification_preferences`): call `mailer.Send`.
5. Record delivery key as processed.
6. `msg.Ack()`.

## Notes
- All steps run in a single DB transaction where possible to avoid partial delivery.
