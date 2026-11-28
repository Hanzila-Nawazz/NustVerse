# `services/notification-worker/internal/repository/notification.go`

## Purpose
PostgreSQL persistence repository for asynchronous notification fan-out, recipient eligibility, email opt-out enforcement, durable SMTP retry claiming, and daily moderator digest scheduling (`NOTF1-4`, `NOTF6`, `REL3`, `20261125000200`, `20261125000400`, `20261125000600`).

**Architectural & Contradiction Reconciliation**:
- **Canonical directory & domain split (`services/worker-notification/internal/repository/delivery_repo.go` + `services/moderation-search/internal/repository/notification_repo.go`)**:
  - Per `blueprint/CHECKLIST.md`, `services/notification-worker/cmd/main.go.md`, `services/worker-notification/internal/repository/delivery_repo.go.md`, and `services/moderation-search/internal/repository/notification_repo.go.md`:
    1. **User-facing HTTP inbox & preference routes** (`ListNotifications`, `UnreadCount`, `MarkRead`, `MarkAllRead`, `GetPreferences`, `UpdatePreferences`, `ListCourseFollows`, `FollowCourse`, `UnfollowCourse`) live in **`services/moderation-search/internal/repository/notification_repo.go`** (`NotificationRepo` for `GET/POST/PUT/DELETE /api/v1/me/*` and `/api/v1/courses/{id}/follow`). They do **not** belong inside the background notification worker!
    2. **Worker notification & email delivery persistence** lives canonically in **`services/worker-notification/internal/repository/delivery_repo.go`** (`DeliveryRepository` / `DeliveryRepo`, `NewDeliveryRepo(pool *db.Pool)`). If `services/notification-worker/internal/repository/notification.go` is kept alongside `outbox.go` during module consolidation, it exposes the exact `DeliveryRepository` / `DeliveryRepo` contract below (with `NotificationRepository = DeliveryRepository` and `NewNotificationRepo = NewDeliveryRepo` compatibility aliases).
- **Fixes 6 contradictions from the earlier thin stub (`20261125000600_create_notifications.sql`)**:
  1. **Replaces non-existent `notification_inbox` (`title`, `body`, `resource_id`, `is_read`)**: The migration creates **`public.notifications`** with columns **`(id, user_id, event_id, kind, created_at, read_at)`** and **`UNIQUE (user_id, event_id, kind)`**. Unread status is `read_at IS NULL`, and resource/course display metadata is joined from `public.event_outbox`, `public.resources`, and `public.courses` when read by `moderation-search`.
  2. **Replaces non-existent `notification_deliveries` / `IsDelivered(deliveryKey)` / `MarkDelivered(deliveryKey)`**: Idempotency is enforced directly by PostgreSQL unique constraints — `UNIQUE (user_id, event_id, kind)` on `public.notifications` and `UNIQUE NULLS NOT DISTINCT (user_id, kind, event_id, digest_date)` on **`public.email_deliveries`** (`(id, user_id, event_id, kind, digest_date, attempts, available_at, sent_at, last_error)`) using atomic `INSERT ... ON CONFLICT DO NOTHING`, eliminating read-then-write race conditions.
  3. **Canonical `email_deliveries.kind` CHECK & `digest_date` rules**: Restricts `email_deliveries.kind` strictly to `'changes_requested' | 'rejected' | 'moderator_digest'` (`event_id IS NOT NULL AND digest_date IS NULL` for event emails; `digest_date IS NOT NULL AND event_id IS NULL` for daily moderator digests).
  4. **Removes HTTP-API-only queries (`ListInbox`, `GetUnreadCount`, `MarkRead`) from the worker**: Moves them cleanly to `services/moderation-search/internal/repository/notification_repo.go` and adds the missing worker methods (`LoadResourceContext`, `ListScopedModeratorIDs`, `ListCourseFollowerIDs`, `EnqueueEmailDelivery`, `ClaimDueEmailDeliveries`, `MarkEmailSent`, `ScheduleEmailRetry`, `SuppressEmailDelivery`, `MarkEmailTerminalFailure`, `EnqueueDailyModeratorDigests`, `LoadModeratorDigestCounts`).
  5. **Adds `*db.Pool` (`services/pkg/db/postgres.go`), recipient eligibility & self-exclusion (`MOD3`, `SEC7`)**: Filters recipients by `profiles.suspended_at IS NULL`, `auth.users.email_confirmed_at IS NOT NULL`, `user_id <> uploader_id`, and `coalesce(notification_preferences.email_enabled, true) = true` (`NOTF6` opt-out).
  6. **Does NOT mutate `public.event_outbox.delivered_at`**: Outbox relaying belongs to state-producing services (`services/pkg/events/outbox.go`); notification workers reference `event_id` only.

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
package repository

type ResourceContext struct {
	ResourceID           uuid.UUID
	Title                string
	UploaderID           uuid.UUID
	UploaderName         string
	UploaderEmail        string
	UploaderEmailEnabled bool
	CourseID             uuid.UUID
	CourseCode           string
	CourseTitle          string
	OfferingID           uuid.UUID
	LatestReason         *string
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

type DeliveryRepository interface {
	LoadResourceContext(ctx context.Context, resourceID uuid.UUID) (ResourceContext, bool, error)
	CreateInboxNotifications(ctx context.Context, eventID uuid.UUID, userIDs []uuid.UUID, kind string) (int64, error)
	ListScopedModeratorIDs(ctx context.Context, courseID uuid.UUID, excludeUserID uuid.UUID) ([]uuid.UUID, error)
	ListCourseFollowerIDs(ctx context.Context, courseID uuid.UUID, excludeUserID uuid.UUID) ([]uuid.UUID, error)
	EnqueueEmailDelivery(ctx context.Context, userID, eventID uuid.UUID, kind string) (*EmailJob, error)
	ClaimDueEmailDeliveries(ctx context.Context, limit int, lease time.Duration) ([]EmailJob, error)
	MarkEmailSent(ctx context.Context, deliveryID uuid.UUID) error
	ScheduleEmailRetry(ctx context.Context, deliveryID uuid.UUID, backoff time.Duration, errMsg string) error
	SuppressEmailDelivery(ctx context.Context, deliveryID uuid.UUID, reason string) error
	MarkEmailTerminalFailure(ctx context.Context, deliveryID uuid.UUID, errMsg string) error
	EnqueueDailyModeratorDigests(ctx context.Context, digestDate time.Time) (int, error)
	LoadModeratorDigestCounts(ctx context.Context, userID uuid.UUID) (pending int, escalated int, err error)
}

// Compatibility aliases during consolidation into services/worker-notification/internal/repository/delivery_repo.go
type NotificationRepository = DeliveryRepository

type DeliveryRepo struct {
	pool *db.Pool
}

type NotificationRepo = DeliveryRepo

func NewDeliveryRepo(pool *db.Pool) *DeliveryRepo
func NewNotificationRepo(pool *db.Pool) *DeliveryRepo
```

Internal helpers:
```go
func dedupeNonNilUUIDs(ids []uuid.UUID) []uuid.UUID
func isEventEmailKind(kind string) bool
```

## Connections to Other Files
- Canonical equivalent lives in `services/worker-notification/internal/repository/delivery_repo.go`.
- Uses `db.Pool` (`WithTx`, `WithReadTx`, `IsRetryablePGError`) from `services/pkg/db/postgres.go`.
- Constructed in `services/notification-worker/cmd/main.go` (canonical: `services/worker-notification/cmd/worker/main.go`).
- Consumed by `services/worker-notification/internal/consumer/event_handler.go`, `services/worker-notification/internal/scheduler/digest.go`, and `services/notification-worker/internal/worker/consumer.go` (and shares semantics with `services/notification-worker/internal/worker/inbox.go`).
- Produces rows in `public.notifications` read by `services/moderation-search/internal/repository/notification_repo.go` (`GET /api/v1/me/notifications`, `/unread-count`).

## Endpoints / Logic Owned
*(Repository layer — exposes no HTTP routes directly; owns SQL transactions against PostgreSQL.)*
- **Resource & Recipient Context (`LoadResourceContext`)**:
  - Inside `WithReadTx`: joins `public.resources r`, `public.profiles p`, `auth.users u`, `LEFT JOIN public.notification_preferences np`, `public.course_offerings o`, and `public.courses c` plus a correlated subquery fetching the latest `public.audit_log.reason` (`entity_type = 'resource' AND entity_id = r.id ORDER BY created_at DESC, id DESC LIMIT 1`), filtered by `p.suspended_at IS NULL AND u.email_confirmed_at IS NOT NULL AND u.email IS NOT NULL`. Returns `(ResourceContext{}, false, nil)` on `pgx.ErrNoRows`.
- **Idempotent Inbox Fan-Out (`CreateInboxNotifications`, `NOTF1`, `NOTF3`, `NOTF4`)**:
  - Deduplicates `userIDs` (skipping `uuid.Nil`); short-circuits `(0, nil)` if empty.
  - Inside `WithTx`:
    ```sql
    INSERT INTO public.notifications (user_id, event_id, kind)
    SELECT uid, $2, $3
    FROM unnest($1::uuid[]) AS uid
    JOIN public.profiles p ON p.id = uid
    WHERE p.suspended_at IS NULL
    ON CONFLICT (user_id, event_id, kind) DO NOTHING
    ```
  - Relying on `UNIQUE (user_id, event_id, kind)` ensures duplicate JetStream deliveries never duplicate inbox rows.
- **Eligible Moderator & Course Follower Queries (`ListScopedModeratorIDs`, `ListCourseFollowerIDs`)**:
  - `ListScopedModeratorIDs`: queries `public.moderator_scopes s JOIN public.programme_courses pc ON pc.programme_id = s.programme_id JOIN public.user_roles ur ON ur.user_id = s.user_id AND ur.role_code = 'moderator' JOIN public.profiles p ON p.id = s.user_id JOIN auth.users u ON u.id = p.id` where `pc.course_id = $1 AND s.user_id <> $2 AND p.suspended_at IS NULL AND u.email_confirmed_at IS NOT NULL`.
  - `ListCourseFollowerIDs`: queries `public.course_follows cf JOIN public.profiles p ON p.id = cf.user_id JOIN auth.users u ON u.id = p.id` where `cf.course_id = $1 AND cf.user_id <> $2 AND p.suspended_at IS NULL AND u.email_confirmed_at IS NOT NULL`.
- **Event Email Enqueuing (`EnqueueEmailDelivery`, `NOTF2`, `NOTF6`, `REL3`)**:
  - Validates `kind` in `("changes_requested", "rejected")`.
  - Inside `WithTx`: checks `p.suspended_at IS NULL AND u.email_confirmed_at IS NOT NULL AND coalesce(np.email_enabled, true) = true` (opt-out check); returns `(nil, nil)` if opted out/ineligible.
  - Inserts `INSERT INTO public.email_deliveries (user_id, event_id, kind, attempts, available_at) VALUES ($1, $2, $3, 1, now() + interval '60 seconds') ON CONFLICT (user_id, kind, event_id, digest_date) DO NOTHING RETURNING id` (`attempts = 1` + 60s lease covers immediate SMTP attempt). Returns `(nil, nil)` on conflict, or hydrates `*EmailJob` otherwise.
- **Concurrent Email Sweeper & Delivery State (`ClaimDueEmailDeliveries`, `MarkEmailSent`, `ScheduleEmailRetry`, `SuppressEmailDelivery`, `MarkEmailTerminalFailure`)**:
  - `ClaimDueEmailDeliveries`: runs in `WithTx` using partial index `email_deliveries_pending_idx` (`WHERE sent_at IS NULL`):
    ```sql
    WITH claimed AS (
        SELECT id FROM public.email_deliveries
        WHERE sent_at IS NULL AND available_at <= now() AND attempts < 5
        ORDER BY available_at ASC, id ASC
        LIMIT $1
        FOR UPDATE SKIP LOCKED
    )
    UPDATE public.email_deliveries d
    SET attempts = d.attempts + 1, available_at = now() + $2::interval
    FROM claimed
    WHERE d.id = claimed.id
    RETURNING d.id, d.user_id, d.event_id, d.kind, d.digest_date, d.attempts
    ```
    Then hydrates `Email`, `DisplayName`, `EmailEnabled`, `ResourceID`, `ResourceTitle`, `CourseCode`, and `Reason`.
  - `MarkEmailSent`: `UPDATE public.email_deliveries SET sent_at = now(), last_error = NULL WHERE id = $1`.
  - `ScheduleEmailRetry`: `UPDATE public.email_deliveries SET available_at = now() + $2::interval, last_error = left($3, 500) WHERE id = $1 AND sent_at IS NULL`.
  - `SuppressEmailDelivery` & `MarkEmailTerminalFailure`: set `available_at = 'infinity'::timestamptz, last_error = left($2, 500) WHERE id = $1 AND sent_at IS NULL`.
- **Daily Moderator Digest (`EnqueueDailyModeratorDigests`, `LoadModeratorDigestCounts`, `NOTF3`)**:
  - `EnqueueDailyModeratorDigests`: inserts `'moderator_digest'` rows with `event_id = NULL`, `digest_date = $1::date` across active verified non-uploading moderators for courses in `public.moderation_queue`, relying on `ON CONFLICT (user_id, kind, event_id, digest_date) DO NOTHING` (`UNIQUE NULLS NOT DISTINCT`).
  - `LoadModeratorDigestCounts`: counts distinct `q.resource_id` and `FILTER (WHERE q.escalation_at <= now())` (`> 72h` escalated items) excluding `r.uploader_id = $1`.

## DB Tables & Columns Touched
- Reads/writes:
  - `public.notifications` (`id`, `user_id`, `event_id`, `kind`, `created_at`, `read_at`)
  - `public.email_deliveries` (`id`, `user_id`, `event_id`, `kind`, `digest_date`, `attempts`, `available_at`, `sent_at`, `last_error`)
- Reads:
  - `public.notification_preferences` (`user_id`, `email_enabled`)
  - `public.course_follows` (`user_id`, `course_id`)
  - `public.moderator_scopes` (`user_id`, `programme_id`, `role_code`)
  - `public.programme_courses` (`programme_id`, `course_id`)
  - `public.user_roles` (`user_id`, `role_code`)
  - `public.profiles` (`id`, `display_name`, `suspended_at`)
  - `auth.users` (`id`, `email`, `email_confirmed_at`)
  - `public.resources` (`id`, `title`, `uploader_id`, `offering_id`)
  - `public.course_offerings` (`id`, `course_id`)
  - `public.courses` (`id`, `code`, `title`)
  - `public.moderation_queue` (`resource_id`, `course_id`, `pending_since`, `escalation_at`)
  - `public.event_outbox` (`id`, `entity_id`, `topic`)
  - `public.audit_log` (`entity_type`, `entity_id`, `reason`, `created_at`).

## Error Handling
- Validates `eventID != uuid.Nil`, non-empty `notifications.kind`, and `email_deliveries.kind` against SQL `CHECK` values before querying PostgreSQL.
- Propagates retryable PostgreSQL SQLSTATE errors (`40001`, `40P01`) cleanly (`db.IsRetryablePGError`) so NATS redelivery or the 30s sweeper retries safely without creating duplicate records.
- Returns non-nil empty slices (`[]uuid.UUID{}`, `[]EmailJob{}`) on zero rows; never logs student email addresses (`SEC7`).

## Config / Env Vars
- None directly; receives `*db.Pool` configured via `DATABASE_URL` and `DB_STATEMENT_TIMEOUT` in `services/notification-worker/cmd/main.go` (`services/worker-notification/cmd/worker/main.go`).

## Test Notes
- Integration tests (`notification_test.go` against disposable PostgreSQL 17.12 with migrations `20261125000100`–`20261125001200`):
  - `CreateInboxNotifications` called twice with the same `(userID, eventID, "resource_published")` inserts 1 row in `public.notifications` with `read_at IS NULL`.
  - `ListScopedModeratorIDs` and `ListCourseFollowerIDs` exclude the uploader, suspended profiles, and unconfirmed accounts.
  - `EnqueueEmailDelivery` returns `nil` when `notification_preferences.email_enabled = false` (`NOTF6`), returns `nil` on repeat `(userID, eventID, "rejected")`, and rejects invalid kinds (`"resource_published"`).
  - Concurrent `ClaimDueEmailDeliveries` calls claim disjoint `email_deliveries` rows via `FOR UPDATE SKIP LOCKED`.
  - `EnqueueDailyModeratorDigests` called twice for the same `digest_date` inserts one row per eligible moderator (`UNIQUE NULLS NOT DISTINCT`) and excludes moderators whose only pending resource is their own upload.
