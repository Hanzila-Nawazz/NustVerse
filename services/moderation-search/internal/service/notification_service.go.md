# `services/moderation-search/internal/service/notification_service.go`

## Purpose
Implements active-student defense-in-depth, payload and UUID validation, pagination clamping, nil-slice normalization, and actor-scoped orchestration for student notification inboxes, unread counters, email opt-out preferences, and course follow subscriptions (`NOTF1`, `NOTF4`, `NOTF5`, `NOTF6`, `PER4`, `20261125000600`). Sits between `services/moderation-search/internal/handler/notification.go` and `services/moderation-search/internal/repository/notification_repo.go`. Synchronous service only ; asynchronous inbox generation and SMTP email delivery are owned by `services/notification-worker`.

## Imports
- `context`
- `log/slog`
- `net/http`
- `github.com/google/uuid`
- `github.com/nustverse/nustverse/services/moderation-search/internal/repository`
- `github.com/nustverse/nustverse/services/pkg/db`
- `github.com/nustverse/nustverse/services/pkg/middleware`

## Exports
```go
package service

type UpdatePreferencesInput struct {
	EmailEnabled *bool `json:"email_enabled"`
}

type NotificationService struct {
	repo   repository.NotificationRepository
	logger *slog.Logger
}

func NewNotificationService(repo repository.NotificationRepository, logger *slog.Logger) *NotificationService

func (s *NotificationService) ListNotifications(ctx context.Context, actor middleware.Actor, unreadOnly bool, limit, offset int) ([]repository.NotificationItem, int64, error)
func (s *NotificationService) UnreadCount(ctx context.Context, actor middleware.Actor) (int64, error)
func (s *NotificationService) MarkRead(ctx context.Context, actor middleware.Actor, notificationID uuid.UUID) error
func (s *NotificationService) MarkAllRead(ctx context.Context, actor middleware.Actor) (int64, error)
func (s *NotificationService) GetPreferences(ctx context.Context, actor middleware.Actor) (repository.NotificationPreferences, error)
func (s *NotificationService) UpdatePreferences(ctx context.Context, actor middleware.Actor, in UpdatePreferencesInput) (repository.NotificationPreferences, error)
func (s *NotificationService) ListCourseFollows(ctx context.Context, actor middleware.Actor, limit, offset int) ([]repository.CourseFollowItem, int64, error)
func (s *NotificationService) FollowCourse(ctx context.Context, actor middleware.Actor, courseID uuid.UUID) error
func (s *NotificationService) UnfollowCourse(ctx context.Context, actor middleware.Actor, courseID uuid.UUID) error
```

Package-local helpers (shared across `package service` in `services/moderation-search/internal/service/`):
```go
func requireActiveStudent(actor middleware.Actor) error
func clampLimitOffset(limit, offset int) (int, int)
```

## Connections to Other Files
- Consumes `repository.NotificationRepository` and DTOs (`NotificationItem`, `NotificationPreferences`, `CourseFollowItem`) from `services/moderation-search/internal/repository/notification_repo.go`.
- Uses `middleware.Actor` (`IsActiveStudent()`) from `services/pkg/middleware/auth.go`.
- Uses `*db.AppError` from `services/pkg/db/postgres.go`.
- Shares package-local `clampLimitOffset` with `services/moderation-search/internal/service/search_service.go` (and `moderation_service.go`).
- Consumed by `services/moderation-search/internal/handler/notification.go` (via `handler.NotificationServicer`).
- Constructed in `services/moderation-search/cmd/server/main.go`.
- Reads rows generated asynchronously by `services/notification-worker/internal/consumer/event_handler.go` and `services/notification-worker/internal/repository/delivery_repo.go`.

## Endpoints / Logic Owned
*(Service layer ; exposes no HTTP routes directly; backs the 9 `/api/v1/me/notifications*`, `/api/v1/me/notification-preferences`, `/api/v1/me/course-follows`, and `/api/v1/courses/{id}/follow` endpoints mounted in `services/moderation-search/internal/router/router.go`.)*

- **Active-Student Defense-in-Depth (`requireActiveStudent`)**:
  - Every exported method verifies `actor.IsActiveStudent()` (`EmailVerified && !IsSuspended && HasProfile && ProgrammeID != nil && AdmissionYear != nil`), returning `*db.AppError` (`403 forbidden`, `"Active verified profile required"`) before calling the repository.
- **Inbox & Read State (`ListNotifications`, `UnreadCount`, `MarkRead`, `MarkAllRead`, `NOTF1`, `NOTF5`)**:
  - `ListNotifications`: calls `clampLimitOffset(limit, offset)` (`limit <= 0` -> `20`, `limit > 100` -> `100`, `offset < 0` -> `0`); calls `s.repo.ListNotifications(ctx, actor.UserID, unreadOnly, limit, offset)`; guarantees a non-nil `[]repository.NotificationItem{}` slice on empty results.
  - `UnreadCount`: delegates `actor.UserID` directly to `s.repo.UnreadCount`.
  - `MarkRead`: rejects `notificationID == uuid.Nil` (`422 validation_error`), then delegates `(actor.UserID, notificationID)` to `s.repo.MarkRead` so users can only mark their own inbox entries (`404 not_found` on missing or foreign IDs ; prevents IDOR).
  - `MarkAllRead`: delegates `actor.UserID` to `s.repo.MarkAllRead`, returning the number of rows marked read (`0` when all are already read).
- **Email Opt-Out Preferences (`GetPreferences`, `UpdatePreferences`, `NOTF6`)**:
  - `GetPreferences`: returns current preference (`EmailEnabled: true` default when no `notification_preferences` row exists yet).
  - `UpdatePreferences`: requires `in.EmailEnabled != nil` (`422 validation_error`, `"email_enabled is required"` when omitted so `{}` cannot silently disable emails), then persists via `s.repo.UpdatePreferences(ctx, actor.UserID, *in.EmailEnabled)`.
- **Course Follows (`ListCourseFollows`, `FollowCourse`, `UnfollowCourse`, `NOTF4`)**:
  - `ListCourseFollows`: calls `clampLimitOffset(limit, offset)`; guarantees a non-nil `[]repository.CourseFollowItem{}` slice.
  - `FollowCourse`: rejects `courseID == uuid.Nil` (`422 validation_error`), then delegates `(actor.UserID, courseID)` to `s.repo.FollowCourse` (verifies active course existence and inserts idempotently).
  - `UnfollowCourse`: rejects `courseID == uuid.Nil` (`422 validation_error`), then delegates `(actor.UserID, courseID)` to `s.repo.UnfollowCourse` (idempotent deletion).

## DB Tables & Columns Touched
- Delegates all SQL operations to `NotificationRepository` (`services/moderation-search/internal/repository/notification_repo.go`):
  - `public.notifications` (`id`, `user_id`, `event_id`, `kind`, `created_at`, `read_at`)
  - `public.notification_preferences` (`user_id`, `email_enabled`)
  - `public.course_follows` (`user_id`, `course_id`, `created_at`)
  - `public.event_outbox` (`id`, `topic`, `entity_id`, `payload`, `created_at`, `delivered_at`)
  - `public.resources` (`id`, `offering_id`, `title`), `public.course_offerings` (`id`, `course_id`), `public.courses` (`id`, `school_id`, `code`, `title`, `is_active`), `public.schools` (`id`, `abbreviation`).

## Error Handling
- Inactive, unverified, suspended, or pre-onboarding `Actor` returns `*db.AppError` (`403`, `Code: "forbidden"`).
- Missing `EmailEnabled` pointer in `UpdatePreferencesInput` or `uuid.Nil` IDs in `MarkRead`/`FollowCourse`/`UnfollowCourse` return `*db.AppError` (`422`, `Code: "validation_error"`).
- Repository `*db.AppError` values (`404 not_found` on foreign/missing notification or missing course, `422 validation_error` on inactive course, `503 service_unavailable` on transient serialization/deadlock) propagate unchanged to `handler/notification.go`.

## Config / Env Vars
- None directly; `logger` defaults to `slog.Default()` if `nil`.

## Test Notes
- Pure unit tests (`notification_service_test.go`) with mock `NotificationRepository`:
  - Unverified, suspended, or incomplete-profile `Actor` receives `403 forbidden` across all 9 methods without calling `repo`.
  - `UpdatePreferences` with `EmailEnabled: nil` returns `422 validation_error` without calling `repo.UpdatePreferences`; `EmailEnabled: false` and `true` persist accurately.
  - `MarkRead`, `FollowCourse`, and `UnfollowCourse` reject `uuid.Nil` with `422`.
  - `ListNotifications` and `ListCourseFollows` clamp `limit <= 0` -> `20`, `limit > 100` -> `100`, `offset < 0` -> `0`, and normalize `nil` slices to `[]`.
  - `MarkRead` (`404` on foreign ID) and `FollowCourse` (`404` missing / `422` inactive course) propagate repository errors cleanly.
