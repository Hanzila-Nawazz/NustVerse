# `services/moderation-search/internal/repository/notification_repo.go`

## Purpose
Encapsulates PostgreSQL persistence for student notification inboxes, unread counters, read-state updates, email opt-out preferences, and course follow subscriptions (`NOTF1`, `NOTF4`, `NOTF5`, `NOTF6`, `PER4`, `supabase/migrations/20261125000600_create_notifications.sql`). Reads notification records written asynchronously by `services/worker-notification` and joins `public.event_outbox`, `public.resources`, `public.course_offerings`, and `public.courses` to present actionable context without duplicating mutable titles or course codes in `public.notifications`.

## Imports
- `context`
- `encoding/json`
- `errors`
- `net/http`
- `time`
- `github.com/google/uuid`
- `github.com/jackc/pgx/v5`
- `github.com/nustverse/nustverse/services/pkg/db`

## Exports
```go
package repository

type NotificationItem struct {
	ID            uuid.UUID       `json:"id"`
	EventID       uuid.UUID       `json:"event_id"`
	Kind          string          `json:"kind"`
	Topic         string          `json:"topic"`
	EntityID      uuid.UUID       `json:"entity_id"`
	ResourceID    *uuid.UUID      `json:"resource_id,omitempty"`
	ResourceTitle *string         `json:"resource_title,omitempty"`
	CourseID      *uuid.UUID      `json:"course_id,omitempty"`
	CourseCode    *string         `json:"course_code,omitempty"`
	CourseTitle   *string         `json:"course_title,omitempty"`
	Payload       json.RawMessage `json:"payload"`
	IsRead        bool            `json:"is_read"`
	ReadAt        *time.Time      `json:"read_at,omitempty"`
	CreatedAt     time.Time       `json:"created_at"`
}

type NotificationPreferences struct {
	UserID       uuid.UUID `json:"user_id"`
	EmailEnabled bool      `json:"email_enabled"`
}

type CourseFollowItem struct {
	CourseID    uuid.UUID `json:"course_id"`
	CourseCode  string    `json:"course_code"`
	CourseTitle string    `json:"course_title"`
	SchoolID    uuid.UUID `json:"school_id"`
	SchoolAbbr  string    `json:"school_abbreviation"`
	FollowedAt  time.Time `json:"followed_at"`
}

type NotificationRepository interface {
	ListNotifications(ctx context.Context, userID uuid.UUID, unreadOnly bool, limit, offset int) ([]NotificationItem, int64, error)
	UnreadCount(ctx context.Context, userID uuid.UUID) (int64, error)
	MarkRead(ctx context.Context, userID, notificationID uuid.UUID) error
	MarkAllRead(ctx context.Context, userID uuid.UUID) (int64, error)
	GetPreferences(ctx context.Context, userID uuid.UUID) (NotificationPreferences, error)
	UpdatePreferences(ctx context.Context, userID uuid.UUID, emailEnabled bool) (NotificationPreferences, error)
	ListCourseFollows(ctx context.Context, userID uuid.UUID, limit, offset int) ([]CourseFollowItem, int64, error)
	FollowCourse(ctx context.Context, userID, courseID uuid.UUID) error
	UnfollowCourse(ctx context.Context, userID, courseID uuid.UUID) error
}

type NotificationRepo struct {
	pool *db.Pool
}

func NewNotificationRepo(pool *db.Pool) *NotificationRepo
```

## Connections to Other Files
- Uses `db.Pool` (`WithTx`, `WithReadTx`, `MapPGError`) and `*db.AppError` from `services/pkg/db/postgres.go`.
- Consumed by `services/moderation-search/internal/service/notification_service.go` (`NotificationService`) and surfaced through `services/moderation-search/internal/handler/notification.go`.
- Constructed in `services/moderation-search/cmd/server/main.go`.
- Reads `public.notifications` rows inserted asynchronously by `services/worker-notification/internal/repository/delivery_repo.go` (`CreateInboxNotifications`).
- JSON field tags match `NotificationItem`, `NotificationPreferences`, and `CourseFollowItem` in `frontend/src/lib/api/types.ts`.

## Endpoints / Logic Owned
*(Repository layer — exposes no HTTP routes directly; implements all 9 `NotificationRepository` persistence operations.)*

- **Inbox Listing & Unread Badge (`ListNotifications`, `UnreadCount`, `NOTF1`, `NOTF5`, `PER4`)**:
  - `ListNotifications`: runs inside `r.pool.WithReadTx` (single read-only snapshot so items and total count agree even when `offset >= total`):
    1. Queries total count:
       ```sql
       SELECT count(*)
       FROM public.notifications
       WHERE user_id = $1 AND ($2::boolean = false OR read_at IS NULL);
       ```
    2. Queries paginated rows (ordered newest-first via `notifications_inbox_idx`):
       ```sql
       SELECT n.id, n.event_id, n.kind, e.topic, e.entity_id,
              r.id AS resource_id, r.title AS resource_title,
              c.id AS course_id, c.code AS course_code, c.title AS course_title,
              e.payload, (n.read_at IS NOT NULL) AS is_read, n.read_at, n.created_at
       FROM public.notifications n
       JOIN public.event_outbox e ON e.id = n.event_id
       LEFT JOIN public.resources r
              ON r.id = e.entity_id AND e.topic = 'resource.status_changed'
       LEFT JOIN public.course_offerings o
              ON o.id = COALESCE(r.offering_id, NULLIF(e.payload->>'offering_id', '')::uuid)
       LEFT JOIN public.courses c ON c.id = o.course_id
       WHERE n.user_id = $1 AND ($2::boolean = false OR n.read_at IS NULL)
       ORDER BY n.created_at DESC, n.id DESC
       LIMIT $3 OFFSET $4;
       ```
       Using `r.id` ensures permanently deleted resources (`ADM3`) yield `resource_id = NULL` instead of dead links, while `COALESCE(r.offering_id, NULLIF(e.payload->>'offering_id', '')::uuid)` preserves course context.
  - `UnreadCount`: runs inside `r.pool.WithReadTx`, executing `SELECT count(*) FROM public.notifications WHERE user_id = $1 AND read_at IS NULL` (uses partial index `notifications_unread_idx`).
- **Read State Updates (`MarkRead`, `MarkAllRead`, `NOTF5`)**:
  - `MarkRead`: runs inside `r.pool.WithTx`:
    ```sql
    UPDATE public.notifications
    SET read_at = coalesce(read_at, now())
    WHERE id = $1 AND user_id = $2
    RETURNING id;
    ```
    If `QueryRow(...).Scan(&id)` returns `pgx.ErrNoRows`, returns `db.MapPGError(err)` (`404 not_found`) without revealing whether `id` belongs to another user (prevents IDOR). Calling `MarkRead` on an already-read notification owned by `userID` preserves the original `read_at` timestamp and returns `nil`.
  - `MarkAllRead`: runs inside `r.pool.WithTx`:
    ```sql
    UPDATE public.notifications
    SET read_at = now()
    WHERE user_id = $1 AND read_at IS NULL;
    ```
    Returns `cmdTag.RowsAffected()`.
- **Email Preferences (`GetPreferences`, `UpdatePreferences`, `NOTF6`)**:
  - `GetPreferences`: runs inside `r.pool.WithReadTx`:
    ```sql
    SELECT user_id, email_enabled
    FROM public.notification_preferences
    WHERE user_id = $1;
    ```
    If `errors.Is(err, pgx.ErrNoRows)`, returns `NotificationPreferences{UserID: userID, EmailEnabled: true}` matching the schema's `DEFAULT true` without performing a write during `GET`.
  - `UpdatePreferences`: runs inside `r.pool.WithTx`:
    ```sql
    INSERT INTO public.notification_preferences (user_id, email_enabled)
    VALUES ($1, $2)
    ON CONFLICT (user_id) DO UPDATE SET email_enabled = excluded.email_enabled
    RETURNING user_id, email_enabled;
    ```
- **Course Follows (`ListCourseFollows`, `FollowCourse`, `UnfollowCourse`, `NOTF4`)**:
  - `ListCourseFollows`: runs inside `r.pool.WithReadTx`:
    1. `SELECT count(*) FROM public.course_follows WHERE user_id = $1`
    2. Queries followed courses:
       ```sql
       SELECT cf.course_id, c.code, c.title, c.school_id, s.abbreviation, cf.created_at
       FROM public.course_follows cf
       JOIN public.courses c ON c.id = cf.course_id
       JOIN public.schools s ON s.id = c.school_id
       WHERE cf.user_id = $1
       ORDER BY c.code ASC, cf.created_at DESC
       LIMIT $2 OFFSET $3;
       ```
  - `FollowCourse`: runs inside `r.pool.WithTx`:
    1. Checks `SELECT is_active FROM public.courses WHERE id = $1`. If `pgx.ErrNoRows`, returns `db.MapPGError(err)` (`404 not_found`); if `!isActive`, returns `&db.AppError{HTTPStatus: http.StatusUnprocessableEntity, Code: "validation_error", Message: "Course is inactive"}`.
    2. Inserts idempotently:
       ```sql
       INSERT INTO public.course_follows (user_id, course_id)
       VALUES ($1, $2)
       ON CONFLICT (user_id, course_id) DO NOTHING;
       ```
  - `UnfollowCourse`: runs inside `r.pool.WithTx`, executing `DELETE FROM public.course_follows WHERE user_id = $1 AND course_id = $2` (idempotent; returns `nil` even if not followed).

## DB Tables & Columns Touched
- `public.notifications` (`id`, `user_id`, `event_id`, `kind`, `created_at`, `read_at`) — SELECT, UPDATE (`read_at`).
- `public.notification_preferences` (`user_id`, `email_enabled`) — SELECT, INSERT/UPDATE (`ON CONFLICT DO UPDATE`).
- `public.course_follows` (`user_id`, `course_id`, `created_at`) — SELECT, INSERT (`ON CONFLICT DO NOTHING`), DELETE.
- `public.event_outbox` (`id`, `topic`, `entity_id`, `payload`) — SELECT (join).
- `public.resources` (`id`, `offering_id`, `title`) — SELECT (left join).
- `public.course_offerings` (`id`, `course_id`) — SELECT (left join).
- `public.courses` (`id`, `school_id`, `code`, `title`, `is_active`) — SELECT.
- `public.schools` (`id`, `abbreviation`) — SELECT (join).

## Error Handling
- Maps PostgreSQL errors via `db.MapPGError(err)`:
  - `pgx.ErrNoRows` on `MarkRead` (missing or foreign `notificationID`) or missing `courses.id` in `FollowCourse` -> `404 not_found`.
  - Inactive course in `FollowCourse` -> `*db.AppError` (`422 validation_error`, `"Course is inactive"`).
  - `23503` (foreign key violation if profile or course is absent) -> `422 validation_error` via `db.MapPGError`.
  - `40001` / `40P01` (serialization failure / deadlock) -> `503 service_unavailable` (`Retryable: true`).
- Always returns non-nil `[]NotificationItem{}` and `[]CourseFollowItem{}` slices on zero rows so handlers emit `[]` instead of `null`.

## Config / Env Vars
- None directly; receives `*db.Pool` configured at startup in `services/moderation-search/cmd/server/main.go`.

## Test Notes
- Integration tests (`notification_repo_test.go`) against disposable PostgreSQL 17.12 (`supabase/migrations/20261125000100`–`20261125001200`):
  - `ListNotifications` returns empty non-nil slice and accurate `total` when inbox is empty or `offset >= total`, filters `unreadOnly=true` accurately, and resolves `course_code`/`course_title` from `event_outbox.payload->>'offering_id'` even after a resource row is deleted.
  - `UnreadCount` tracks unread count and drops to `0` after `MarkRead` / `MarkAllRead`; repeating `MarkRead` preserves original `read_at`.
  - **Security (IDOR)**: `MarkRead` invoked by user B on user A's `notificationID` returns `404 not_found` and leaves `read_at` NULL.
  - `GetPreferences` returns `EmailEnabled: true` before any row exists, and `UpdatePreferences(false)` persists opt-out (`NOTF6`).
  - `FollowCourse` is idempotent on duplicate calls, returns `404` for unknown `courseID` and `422` for `courses.is_active = false`, and `UnfollowCourse` removes the row cleanly.
