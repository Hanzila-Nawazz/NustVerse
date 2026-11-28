# `services/notification-worker/internal/worker/inbox.go`

## Purpose
Persists idempotent in-app notification inbox rows (`public.notifications`), resolves active verified recipients (uploaders, scoped moderators, course followers), checks email opt-out preferences (`public.notification_preferences`), and enqueues durable email jobs (`public.email_deliveries`) for workflow events (`NOTF1-4`, `NOTF6`, `REL3`, `20261125000600`).

**Architectural & Contradiction Reconciliation**:
- **Consolidation with `services/worker-notification/internal/repository/delivery_repo.go`**: Per `blueprint/CHECKLIST.md`, `services/notification-worker/go.mod.md`, and `services/notification-worker/cmd/main.go.md`, the notification worker's SQL persistence was consolidated into **`services/worker-notification/internal/repository/delivery_repo.go`** (`DeliveryRepo`) and **`services/worker-notification/internal/consumer/event_handler.go`** (`EventHandler`). If `services/notification-worker/internal/worker/inbox.go` is retained during module consolidation, it MUST target the real PostgreSQL schema below rather than the non-existent tables in the earlier thin stub.
- **Fixes 6 contradictions from the earlier thin stub (`20261125000600_create_notifications.sql`)**:
  1. **Replaces non-existent `public.notification_inbox` (`is_read`, `title`, `body`, `resource_id`)**: The migration creates **`public.notifications`** with columns `(id, user_id, event_id, kind, created_at, read_at)` and **`UNIQUE (user_id, event_id, kind)`**. Unread state is represented by `read_at IS NULL` (not `is_read`), and resource/course display metadata is joined from `public.event_outbox` / `public.resources` / `public.courses` when reading inbox rows (`notification_repo.go`).
  2. **Replaces non-existent `public.notification_deliveries` (`delivery_key`)**: Idempotency is enforced directly by PostgreSQL unique constraints: `UNIQUE (user_id, event_id, kind)` on `public.notifications` and `UNIQUE NULLS NOT DISTINCT (user_id, kind, event_id, digest_date)` on **`public.email_deliveries`** (`ON CONFLICT DO NOTHING`) — there is no `notification_deliveries` table or `MarkDelivered(deliveryKey)` function.
  3. **Canonical `notifications.kind` & `email_deliveries.kind` values (`NOTF1-4`, `event_handler.go`, `20261125000600`)**: Uses `"resource_pending_review"`, `"resource_published"`, `"resource_changes_requested"`, `"resource_rejected"`, `"resource_hidden"`, `"resource_archived"`, `"resource_check_failed"`, `"moderator_queue_item"`, and `"followed_course_published"` for `public.notifications.kind`, and strictly `'changes_requested' | 'rejected' | 'moderator_digest'` for `public.email_deliveries.kind` (enforced by CHECK constraint).
  4. **Uses `*db.Pool` (`services/pkg/db/postgres.go`)**: Executes inside `pool.WithTx` / `pool.WithReadTx` rather than bare `*pgxpool.Pool` queries.
  5. **Enforces recipient eligibility, privacy & self-exclusion (`MOD4`, `SEC7`)**: Filters recipients by `profiles.suspended_at IS NULL` and `auth.users.email_confirmed_at IS NOT NULL`, excludes the uploader (`user_id <> uploader_id`) from `"moderator_queue_item"` and `"followed_course_published"` fan-out, and checks `coalesce(notification_preferences.email_enabled, true)` before enqueuing `public.email_deliveries` (`NOTF6`).
  6. **Does NOT mutate `public.event_outbox.delivered_at`**: Outbox relay (`services/pkg/events/outbox.go`) in state-producing services owns `event_outbox.delivered_at`; notification workers only read `event_outbox` / reference `event_id` via foreign key.

## Imports
- `context`
- `errors`
- `fmt`
- `time`
- `github.com/google/uuid`
- `github.com/jackc/pgx/v5`
- `github.com/nustverse/nustverse/services/pkg/db`

## Exports
```go
package worker

type InboxStore struct {
	pool *db.Pool
}

type EmailJob struct {
	ID            uuid.UUID
	UserID        uuid.UUID
	Email         string
	DisplayName   string
	EmailEnabled  bool
	EventID       *uuid.UUID
	Kind          string // "changes_requested" | "rejected" | "moderator_digest"
	DigestDate    *time.Time
	Attempts      int
	ResourceID    *uuid.UUID
	ResourceTitle *string
	CourseCode    *string
	Reason        *string
}

func NewInboxStore(pool *db.Pool) *InboxStore

func (s *InboxStore) CreateInboxEntries(ctx context.Context, eventID uuid.UUID, userIDs []uuid.UUID, kind string) (int64, error)
func (s *InboxStore) ListScopedModeratorIDs(ctx context.Context, courseID, excludeUserID uuid.UUID) ([]uuid.UUID, error)
func (s *InboxStore) ListCourseFollowerIDs(ctx context.Context, courseID, excludeUserID uuid.UUID) ([]uuid.UUID, error)
func (s *InboxStore) EnqueueEmailDelivery(ctx context.Context, userID, eventID uuid.UUID, kind string) (*EmailJob, error)
func (s *InboxStore) MarkEmailSent(ctx context.Context, deliveryID uuid.UUID) error
func (s *InboxStore) ScheduleEmailRetry(ctx context.Context, deliveryID uuid.UUID, backoff time.Duration, errMsg string) error
```

Internal helpers:
```go
func isAllowedEmailKind(kind string) bool
func dedupeUUIDs(ids []uuid.UUID) []uuid.UUID
```

## Connections to Other Files
- Equivalent canonical implementation lives in `services/worker-notification/internal/repository/delivery_repo.go` (`DeliveryRepo`) and is invoked by `services/worker-notification/internal/consumer/event_handler.go`.
- Uses `db.Pool` (`WithTx`, `WithReadTx`, `IsRetryablePGError`) from `services/pkg/db/postgres.go`.
- Consumes `EventEnvelope` (`EventID`, `EntityID`) published from `public.event_outbox` via `services/pkg/events/nats.go`.
- Invoked by `services/notification-worker/internal/worker/consumer.go` and `services/notification-worker/cmd/main.go`.
- Produces rows in `public.notifications` read by `services/moderation-search/internal/repository/notification_repo.go` (`GET /api/v1/me/notifications`, `/unread-count`, `/read`).

## Endpoints / Logic Owned
*(Background worker persistence module — exposes no HTTP routes.)*
- **Idempotent Inbox Fan-Out (`CreateInboxEntries`, `NOTF1`, `NOTF3`, `NOTF4`)**:
  - Deduplicates `userIDs` (skipping `uuid.Nil`); returns `(0, nil)` immediately if empty.
  - Validates `eventID != uuid.Nil` and non-empty `kind`.
  - Executes inside `s.pool.WithTx`:
    ```sql
    INSERT INTO public.notifications (user_id, event_id, kind)
    SELECT uid, $2, $3
    FROM unnest($1::uuid[]) AS uid
    JOIN public.profiles p ON p.id = uid
    WHERE p.suspended_at IS NULL
    ON CONFLICT (user_id, event_id, kind) DO NOTHING
    ```
  - Guarantees NATS JetStream redelivery of the same `event_id` never creates duplicate `notifications` rows (`read_at` remains `NULL` for unread).
- **Eligible Recipient Lookup (`ListScopedModeratorIDs`, `ListCourseFollowerIDs`)**:
  - `ListScopedModeratorIDs`: queries `public.moderator_scopes s JOIN public.programme_courses pc ON pc.programme_id = s.programme_id JOIN public.user_roles ur ON ur.user_id = s.user_id AND ur.role_code = 'moderator' JOIN public.profiles p ON p.id = s.user_id JOIN auth.users u ON u.id = p.id` where `pc.course_id = $1 AND s.user_id <> $2 AND p.suspended_at IS NULL AND u.email_confirmed_at IS NOT NULL`.
  - `ListCourseFollowerIDs`: queries `public.course_follows cf JOIN public.profiles p ON p.id = cf.user_id JOIN auth.users u ON u.id = p.id` where `cf.course_id = $1 AND cf.user_id <> $2 AND p.suspended_at IS NULL AND u.email_confirmed_at IS NOT NULL`.
- **Durable Opt-Out-Aware Email Enqueue (`EnqueueEmailDelivery`, `NOTF2`, `NOTF6`, `REL3`)**:
  - Validates `kind` in `{"changes_requested", "rejected"}` (matching `public.email_deliveries` constraint when `event_id IS NOT NULL` and `digest_date IS NULL`).
  - Inside `s.pool.WithTx`: checks `public.profiles p JOIN auth.users u ON u.id = p.id LEFT JOIN public.notification_preferences np ON np.user_id = p.id` where `p.suspended_at IS NULL AND u.email_confirmed_at IS NOT NULL AND coalesce(np.email_enabled, true) = true`. If opted out or ineligible, returns `(nil, nil)`.
  - Inserts into `public.email_deliveries (user_id, event_id, kind, attempts, available_at) VALUES ($1, $2, $3, 1, now() + interval '60 seconds') ON CONFLICT (user_id, kind, event_id, digest_date) DO NOTHING RETURNING id`.
  - If conflict (`pgx.ErrNoRows`), returns `(nil, nil)` so duplicate NATS messages never trigger duplicate SMTP emails; otherwise hydrates and returns `*EmailJob` (joining `event_outbox`, `resources`, `course_offerings`, `courses`, and latest `audit_log` reason).
- **Delivery State Transitions (`MarkEmailSent`, `ScheduleEmailRetry`)**:
  - `MarkEmailSent`: `UPDATE public.email_deliveries SET sent_at = now(), last_error = NULL WHERE id = $1`.
  - `ScheduleEmailRetry`: `UPDATE public.email_deliveries SET available_at = now() + $2::interval, last_error = left($3, 500) WHERE id = $1 AND sent_at IS NULL`.

## DB Tables & Columns Touched
- Reads/writes `public.notifications` (`id`, `user_id`, `event_id`, `kind`, `created_at`, `read_at`).
- Reads/writes `public.email_deliveries` (`id`, `user_id`, `event_id`, `kind`, `digest_date`, `attempts`, `available_at`, `sent_at`, `last_error`).
- Reads `public.notification_preferences` (`user_id`, `email_enabled`), `public.course_follows` (`user_id`, `course_id`), `public.moderator_scopes` (`user_id`, `programme_id`), `public.programme_courses` (`programme_id`, `course_id`), `public.user_roles` (`user_id`, `role_code`), `public.profiles` (`id`, `display_name`, `suspended_at`), `auth.users` (`id`, `email`, `email_confirmed_at`), `public.event_outbox` (`id`, `entity_id`, `topic`), `public.resources` (`id`, `title`, `offering_id`), `public.course_offerings` (`id`, `course_id`), `public.courses` (`id`, `code`), and `public.audit_log` (`entity_type`, `entity_id`, `reason`, `created_at`).

## Error Handling
- Rejects `eventID == uuid.Nil`, invalid `email_deliveries.kind`, or empty `kind` before opening a DB transaction.
- Handles `23503` foreign-key absence on `event_id` (if event/resource no longer exists) vs transient `40001`/`40P01` DB errors (`db.IsRetryablePGError`) cleanly so the NATS pull consumer calls `Term()` on permanent poison records and `NakWithDelay()` on transient DB failures.
- Never logs student email addresses or raw SMTP secrets (`SEC7`, `SEC8`).

## Config / Env Vars
- None directly; uses `*db.Pool` configured by `services/notification-worker/cmd/main.go` (`DATABASE_URL`, `DB_MAX_CONNS`, `DB_STATEMENT_TIMEOUT`).

## Test Notes
- Integration tests against disposable PostgreSQL 17.12 (`supabase/migrations/20261125000100`–`20261125001200`):
  - Calling `CreateInboxEntries` twice with the same `(userID, eventID, "resource_published")` inserts exactly 1 row in `public.notifications` with `read_at IS NULL`.
  - `ListScopedModeratorIDs` and `ListCourseFollowerIDs` exclude `excludeUserID` (uploader), suspended profiles, and unverified emails.
  - `EnqueueEmailDelivery` returns `nil` when `notification_preferences.email_enabled = false` (`NOTF6`), returns `nil` on repeat `(userID, eventID, "rejected")`, and rejects invalid `kind` (`"resource_published"`) per `email_deliveries` CHECK constraint.
  - `MarkEmailSent` sets `sent_at` and clears `last_error`; `ScheduleEmailRetry` leaves `sent_at` `NULL` and updates `available_at` + truncated `last_error`.
