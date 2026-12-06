# `services/notification-worker/internal/repository/delivery_repo.go`

## Purpose
Encapsulates all PostgreSQL persistence for `notification-worker` (`NOTF1-6`, `REL3`, `20261125000200`, `20261125000400`, `20261125000600`). Handles recipient resolution (`profiles`, `app_private.auth_user(uuid)`, `moderator_scopes`, `course_follows`, `notification_preferences`), idempotent `public.notifications` inbox fan-out, `public.email_deliveries` claiming with `FOR UPDATE SKIP LOCKED`, daily moderator digest enqueuing (`UNIQUE NULLS NOT DISTINCT`), and live `moderation_queue` aggregation.


## Imports
- `context`
- `errors`
- `fmt`
- `net/http`
- `time`
- `github.com/google/uuid`
- `github.com/jackc/pgx/v5`
- `github.com/jackc/pgx/v5/pgtype`
- `github.com/nustverse/nustverse/services/pkg/db`

## Exports
```go
package repository

type ResourceContext struct {
	ResourceID           uuid.UUID
 Status string
 RevisionID *uuid.UUID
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
 RevisionID *uuid.UUID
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

type DeliveryRepo struct {
	pool *db.Pool
}

func NewDeliveryRepo(pool *db.Pool) *DeliveryRepo
```

## Connections to Other Files
- Uses `db.Pool` (`WithTx`, `WithReadTx`, `MapPGError`, `*db.AppError`) from `services/pkg/db/postgres.go`.
- Constructed in `services/notification-worker/cmd/worker/main.go`.
- Consumed by `services/notification-worker/internal/consumer/event_handler.go` and `services/notification-worker/internal/scheduler/digest.go`.
- Produces rows in `public.notifications` read by `frontend/src/lib/domain/notifications.ts`.

## Endpoints / Logic Owned
*(Repository layer ; exposes no HTTP routes directly; implements all 12 `DeliveryRepository` persistence operations.)*

- **Resource & Uploader Context (`LoadResourceContext`)**:
  - Runs in `WithReadTx`:
    ```sql
    SELECT r.id, coalesce(r.title, ''), r.uploader_id, p.display_name, u.email,
           coalesce(np.email_enabled, true), o.course_id, c.code, c.title, r.offering_id,
           (SELECT a.reason FROM public.audit_log a
            WHERE a.entity_type = 'resource' AND a.entity_id = r.id
            ORDER BY a.created_at DESC, a.id DESC LIMIT 1) AS latest_reason
    FROM public.resources r
    JOIN public.profiles p ON p.id = r.uploader_id
    CROSS JOIN LATERAL app_private.auth_user(p.id) u
    LEFT JOIN public.notification_preferences np ON np.user_id = p.id
    JOIN public.course_offerings o ON o.id = r.offering_id
    JOIN public.courses c ON c.id = o.course_id
    WHERE r.id = $1
      AND p.suspended_at IS NULL
      AND p.programme_id IS NOT NULL
      AND p.admission_year IS NOT NULL
      AND u.email_confirmed_at IS NOT NULL
      AND u.email IS NOT NULL;
    ```
  - Returns `(ResourceContext{}, false, nil)` on `pgx.ErrNoRows` (removed/suspended resource or unverified/incomplete user).
- **Idempotent Inbox Fan-Out (`CreateInboxNotifications`, `NOTF1`, `NOTF3`, `NOTF4`)**:
  - Returns `(0, nil)` immediately if `len(userIDs) == 0`.
  - Runs in `WithTx`:
    ```sql
    INSERT INTO public.notifications (user_id, event_id, kind)
    SELECT uid, $2::uuid, $3::text FROM unnest($1::uuid[]) AS uid
    ON CONFLICT (user_id, event_id, kind) DO NOTHING;
    ```
  - Relies on `UNIQUE (user_id, event_id, kind)` (`20261125000600`) so NATS redelivery never duplicates inbox rows.
- **Scoped Moderator & Follower Lookup (`ListScopedModeratorIDs`, `ListCourseFollowerIDs`)**:
  - `ListScopedModeratorIDs`: runs in `WithReadTx`:
    ```sql
    SELECT DISTINCT s.user_id
    FROM public.moderator_scopes s
    JOIN public.programme_courses pc ON pc.programme_id = s.programme_id
    JOIN public.user_roles ur ON ur.user_id = s.user_id AND ur.role_code = 'moderator'
    JOIN public.profiles p ON p.id = s.user_id
    CROSS JOIN LATERAL app_private.auth_user(p.id) u
    WHERE pc.course_id = $1
      AND s.user_id <> $2
      AND p.suspended_at IS NULL
      AND p.programme_id IS NOT NULL
      AND p.admission_year IS NOT NULL
      AND u.email_confirmed_at IS NOT NULL;
    ```
  - `ListCourseFollowerIDs`: runs in `WithReadTx` over `public.course_follows cf JOIN public.profiles p ON p.id = cf.user_id CROSS JOIN LATERAL app_private.auth_user(p.id) u` with `cf.course_id = $1 AND cf.user_id <> $2 AND p.suspended_at IS NULL AND p.programme_id IS NOT NULL AND p.admission_year IS NOT NULL AND u.email_confirmed_at IS NOT NULL`.
  - Both return non-nil `[]uuid.UUID{}` on zero rows.
- **Event Email Enqueuing (`EnqueueEmailDelivery`, `NOTF2`, `NOTF6`)**:
  - Validates `kind` in `{"changes_requested", "rejected"}` (matching `public.email_deliveries` CHECK; returns `*db.AppError` `422 validation_error` otherwise).
  - Runs inside `WithTx`:
    1. Checks active verified user (`suspended_at IS NULL`, `email_confirmed_at IS NOT NULL`, `email IS NOT NULL`) and `coalesce(np.email_enabled, true) = true`; if opted out or ineligible, returns `(nil, nil)`.
    2. Inserts:
       ```sql
       INSERT INTO public.email_deliveries (user_id, event_id, kind, attempts, available_at)
       VALUES ($1, $2, $3, 1, now() + interval '60 seconds')
       ON CONFLICT (user_id, kind, event_id, digest_date) DO NOTHING
       RETURNING id;
       ```
       Sets initial `attempts = 1` + 60s lease because `EventHandler` immediately attempts SMTP delivery. If `pgx.ErrNoRows` (already inserted by an earlier delivery), returns `(nil, nil)`.
    3. Hydrates and returns `*EmailJob` joining `profiles`, `app_private.auth_user(uuid)`, `event_outbox`, `resources`, `course_offerings`, `courses`, and latest `audit_log` reason.
- **Concurrent Email Claiming & State Updates (`ClaimDueEmailDeliveries`, `MarkEmailSent`, `ScheduleEmailRetry`, `SuppressEmailDelivery`, `MarkEmailTerminalFailure`)**:
  - `ClaimDueEmailDeliveries`: runs in `WithTx`, binding `pgtype.Interval{Microseconds: lease.Microseconds(), Valid: true}` (`lease > 0`) and claiming due rows via `email_deliveries_pending_idx`:
    ```sql
    WITH claimed AS (
        SELECT id FROM public.email_deliveries
        WHERE sent_at IS NULL AND available_at <= now() AND attempts < 5
        ORDER BY available_at ASC, id ASC
        LIMIT $1
        FOR UPDATE SKIP LOCKED
    ),
    updated AS (
        UPDATE public.email_deliveries d
        SET attempts = d.attempts + 1, available_at = now() + $2::interval
        FROM claimed
        WHERE d.id = claimed.id
        RETURNING d.id, d.user_id, d.event_id, d.kind, d.digest_date, d.attempts
    )
    SELECT upd.id, upd.user_id, coalesce(u.email, ''), p.display_name,
           (p.suspended_at IS NULL AND u.email_confirmed_at IS NOT NULL AND u.email IS NOT NULL
            AND coalesce(np.email_enabled, true)) AS email_enabled,
           upd.event_id, upd.kind, upd.digest_date, upd.attempts,
           r.id AS resource_id, r.title AS resource_title, c.code AS course_code, al.reason
    FROM updated upd
    JOIN public.profiles p ON p.id = upd.user_id
    CROSS JOIN LATERAL app_private.auth_user(p.id) u
    LEFT JOIN public.notification_preferences np ON np.user_id = upd.user_id
    LEFT JOIN public.event_outbox e ON e.id = upd.event_id
    LEFT JOIN public.resources r ON r.id = e.entity_id AND e.topic = 'resource.status_changed'
    LEFT JOIN public.course_offerings o ON o.id = r.offering_id
    LEFT JOIN public.courses c ON c.id = o.course_id
    LEFT JOIN LATERAL (
        SELECT a.reason FROM public.audit_log a
        WHERE a.entity_type = 'resource' AND a.entity_id = r.id
        ORDER BY a.created_at DESC, a.id DESC LIMIT 1
    ) al ON r.id IS NOT NULL
    ORDER BY upd.id ASC;
    ```
  - `MarkEmailSent`: `UPDATE public.email_deliveries SET sent_at = now(), last_error = NULL WHERE id = $1`.
  - `ScheduleEmailRetry`: binds `pgtype.Interval{Microseconds: backoff.Microseconds(), Valid: true}` and runs `UPDATE public.email_deliveries SET available_at = now() + $2::interval, last_error = left($3, 500) WHERE id = $1 AND sent_at IS NULL`.
  - `SuppressEmailDelivery`: `UPDATE public.email_deliveries SET available_at = 'infinity'::timestamptz, last_error = left($2, 500) WHERE id = $1 AND sent_at IS NULL` (stops future sweeps without falsifying `sent_at`).
  - `MarkEmailTerminalFailure`: `UPDATE public.email_deliveries SET available_at = 'infinity'::timestamptz, last_error = left($2, 500) WHERE id = $1 AND sent_at IS NULL`.
- **Daily Moderator Digest (`EnqueueDailyModeratorDigests`, `LoadModeratorDigestCounts`, `NOTF3`)**:
  - `EnqueueDailyModeratorDigests`: runs in `WithTx`:
    ```sql
    INSERT INTO public.email_deliveries (user_id, event_id, kind, digest_date)
    SELECT DISTINCT s.user_id, NULL::uuid, 'moderator_digest', $1::date
    FROM public.moderation_queue q
    JOIN public.resources r ON r.id = q.resource_id
    JOIN public.programme_courses pc ON pc.course_id = q.course_id
    JOIN public.moderator_scopes s ON s.programme_id = pc.programme_id
    JOIN public.user_roles ur ON ur.user_id = s.user_id AND ur.role_code = 'moderator'
    JOIN public.profiles p ON p.id = s.user_id
    CROSS JOIN LATERAL app_private.auth_user(p.id) u
    LEFT JOIN public.notification_preferences np ON np.user_id = s.user_id
    WHERE r.uploader_id <> s.user_id
      AND p.suspended_at IS NULL
      AND p.programme_id IS NOT NULL
      AND p.admission_year IS NOT NULL
      AND u.email_confirmed_at IS NOT NULL
      AND u.email IS NOT NULL
      AND coalesce(np.email_enabled, true) = true
    ON CONFLICT (user_id, kind, event_id, digest_date) DO NOTHING;
    ```
    Returns `int(cmdTag.RowsAffected())`.
  - `LoadModeratorDigestCounts`: runs in `WithReadTx`, returning `count(DISTINCT q.resource_id)` and `count(DISTINCT q.resource_id) FILTER (WHERE q.escalation_at <= now())` across `public.moderation_queue q JOIN public.resources r ON r.id = q.resource_id JOIN public.programme_courses pc ON pc.course_id = q.course_id JOIN public.moderator_scopes s ON s.programme_id = pc.programme_id WHERE s.user_id = $1 AND r.uploader_id <> $1`.

## DB Tables & Columns Touched
- Reads/writes `public.notifications` (`id`, `user_id`, `event_id`, `kind`, `created_at`, `read_at`), `public.email_deliveries` (`id`, `user_id`, `event_id`, `kind`, `digest_date`, `attempts`, `available_at`, `sent_at`, `last_error`).
- Reads `public.notification_preferences` (`user_id`, `email_enabled`), `public.course_follows` (`user_id`, `course_id`), `public.moderator_scopes` (`user_id`, `programme_id`), `public.programme_courses` (`programme_id`, `course_id`), `public.user_roles` (`user_id`, `role_code`), `public.profiles` (`id`, `display_name`, `programme_id`, `admission_year`, `suspended_at`), `app_private.auth_user(uuid)` (`id`, `email`, `email_confirmed_at`), `public.resources` (`id`, `uploader_id`, `offering_id`, `title`), `public.course_offerings` (`id`, `course_id`), `public.courses` (`id`, `code`, `title`), `public.moderation_queue` (`resource_id`, `course_id`, `pending_since`, `escalation_at`), `public.event_outbox` (`id`, `topic`, `entity_id`, `payload`), `public.audit_log` (`id`, `entity_type`, `entity_id`, `reason`, `created_at`).

## Error Handling
- Maps PostgreSQL errors via `db.MapPGError(err)` (`40001`/`40P01` -> retryable `503`, `23503`/`23514` -> `422 validation_error`) so consumers and schedulers retry transient errors on the next poll or NATS redelivery.
- Respects all `email_deliveries` check constraints (`event_id IS NOT NULL AND digest_date IS NULL` for `changes_requested`/`rejected`; `digest_date IS NOT NULL AND event_id IS NULL` for `moderator_digest`).
- Never prints or logs recipient email addresses or email contents (`SEC7`, `SEC8`).

## Config / Env Vars
- None directly; receives `*db.Pool` configured by `services/notification-worker/cmd/worker/main.go`.

## Test Notes
- Integration tests (`delivery_repo_test.go`) against disposable PostgreSQL 17.12 (`supabase/migrations/20261125000100`–`20261125001200`):
  - `CreateInboxNotifications` is idempotent on repeat `(user_id, event_id, kind)` calls (`public.notifications` row count stays exact).
  - `ListScopedModeratorIDs` returns each eligible moderator once even when the moderator holds multiple batch rows in `moderator_scopes` or multiple shared programmes for `course_id`, and excludes `excludeUserID`.
  - `EnqueueEmailDelivery` skips opted-out users (`notification_preferences.email_enabled = false`) and returns `nil` on duplicate `event_id`.
  - Concurrent `ClaimDueEmailDeliveries` calls claim disjoint `email_deliveries` rows via `FOR UPDATE SKIP LOCKED`, and hydrate `moderator_digest` and deleted-resource rows cleanly with `LEFT JOIN`.
  - `EnqueueDailyModeratorDigests` called concurrently by two workers for the same `digest_date` inserts each moderator once (`UNIQUE NULLS NOT DISTINCT (user_id, kind, event_id, digest_date)`) and excludes moderators whose only pending resource is their own upload.
  - `LoadModeratorDigestCounts` accurately separates total pending vs `escalation_at <= now()` (`>72h`).

## Implementation corrections
ResourceContext includes current Status and RevisionID; EmailJob includes the immutable event RevisionID.
Email reasons match the event status and its timestamp, rather than an unrelated later audit action.
Inbox INSERT deduplicates input IDs, explicitly casts UUID/text parameters and filters eligible recipients.
Digest counts also recheck active moderator role, profile eligibility and current email preference.
ClaimDueEmailDeliveries terminates expired attempts >=5 with infinity availability after a final-attempt crash.
WithAttempt fences completion/retry/suppression against a later claim. Mutable delivery writes use the claimed
attempt where supplied. Internal transactionStore permits unit injection without changing public constructors.
Tagged integration replays all migrations against a fresh disposable database and uses the restricted notification role with Auth schema usage revoked.

## Runtime settings

Read notifications.email_attempts when leasing and recovering due deliveries.
