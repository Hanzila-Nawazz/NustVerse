# `services/moderation-search/internal/handler/notification.go`

## Purpose
Exposes HTTP JSON handlers for student notification inboxes, unread badge counters, single and bulk mark-read actions, email opt-out preferences, and course follow subscriptions (`NOTF1`, `NOTF4`, `NOTF5`, `NOTF6`, `PER4`, `20261125000600`). Parses query/path/JSON inputs, extracts the authenticated `middleware.Actor`, and delegates business validation, active-student checks, and persistence to `service.NotificationService`.

## Imports
- `context`
- `net/http`
- `strconv`
- `strings`
- `github.com/google/uuid`
- `github.com/nustverse/nustverse/services/moderation-search/internal/repository`
- `github.com/nustverse/nustverse/services/moderation-search/internal/service`
- `github.com/nustverse/nustverse/services/pkg/db`
- `github.com/nustverse/nustverse/services/pkg/httputil`
- `github.com/nustverse/nustverse/services/pkg/middleware`

## Exports
```go
package handler

type NotificationServicer interface {
	ListNotifications(ctx context.Context, actor middleware.Actor, unreadOnly bool, limit, offset int) ([]repository.NotificationItem, int64, error)
	UnreadCount(ctx context.Context, actor middleware.Actor) (int64, error)
	MarkRead(ctx context.Context, actor middleware.Actor, notificationID uuid.UUID) error
	MarkAllRead(ctx context.Context, actor middleware.Actor) (int64, error)
	GetPreferences(ctx context.Context, actor middleware.Actor) (repository.NotificationPreferences, error)
	UpdatePreferences(ctx context.Context, actor middleware.Actor, in service.UpdatePreferencesInput) (repository.NotificationPreferences, error)
	ListCourseFollows(ctx context.Context, actor middleware.Actor, limit, offset int) ([]repository.CourseFollowItem, int64, error)
	FollowCourse(ctx context.Context, actor middleware.Actor, courseID uuid.UUID) error
	UnfollowCourse(ctx context.Context, actor middleware.Actor, courseID uuid.UUID) error
}

type UnreadCountResponse struct {
	UnreadCount int64 `json:"unread_count"`
}

type MarkAllReadResponse struct {
	MarkedCount int64 `json:"marked_count"`
}

type NotificationHandler struct {
	svc NotificationServicer
}

func NewNotificationHandler(svc NotificationServicer) *NotificationHandler
func (h *NotificationHandler) ListNotifications(w http.ResponseWriter, r *http.Request)
func (h *NotificationHandler) UnreadCount(w http.ResponseWriter, r *http.Request)
func (h *NotificationHandler) MarkRead(w http.ResponseWriter, r *http.Request)
func (h *NotificationHandler) MarkAllRead(w http.ResponseWriter, r *http.Request)
func (h *NotificationHandler) GetPreferences(w http.ResponseWriter, r *http.Request)
func (h *NotificationHandler) UpdatePreferences(w http.ResponseWriter, r *http.Request)
func (h *NotificationHandler) ListCourseFollows(w http.ResponseWriter, r *http.Request)
func (h *NotificationHandler) FollowCourse(w http.ResponseWriter, r *http.Request)
func (h *NotificationHandler) UnfollowCourse(w http.ResponseWriter, r *http.Request)
```

Internal helper:
```go
func parseOptionalBoolQuery(r *http.Request, name string) (bool, error)
```

## Connections to Other Files
- Mounted in `services/moderation-search/internal/router/router.go` under `Authenticate` + `RequireCompleteProfile` + `DefaultIPPolicy`:
  - `GET /api/v1/me/notifications`
  - `GET /api/v1/me/notifications/unread-count`
  - `POST /api/v1/me/notifications/{id}/read`
  - `POST /api/v1/me/notifications/read-all`
  - `GET /api/v1/me/notification-preferences`
  - `PUT /api/v1/me/notification-preferences`
  - `GET /api/v1/me/course-follows`
  - `PUT /api/v1/courses/{id}/follow`
  - `DELETE /api/v1/courses/{id}/follow`
- Constructed in `services/moderation-search/cmd/server/main.go`, receiving `*service.NotificationService` (`services/moderation-search/internal/service/notification_service.go`).
- Returns DTOs (`NotificationItem`, `NotificationPreferences`, `CourseFollowItem`) from `services/moderation-search/internal/repository/notification_repo.go`.
- Uses package-local `actorOrUnauthorized` (`services/moderation-search/internal/handler/moderation.go`) and `middleware.Actor` (`services/pkg/middleware/auth.go`).
- Uses `httputil` helpers (`DecodeJSON`, `ParseUUIDParam`, `ParsePagination`, `WriteJSON`, `WriteNoContent`, `WriteAppError`, `ListResponse`, `PageMeta`) from `services/pkg/httputil/response.go`.
- Consumed by `frontend/src/lib/api/client.ts` (`api.notifications.*`), `frontend/src/components/layout/AppShell.tsx` (`unreadCount`), `frontend/src/app/notifications/page.tsx`, and `frontend/src/app/search/page.tsx` (`followCourse`/`unfollowCourse`).
- Routed upstream by Kong (`infra/kong/kong.yml` -> `http://moderation-search:8083`).

## Endpoints / Logic Owned

| Method | Path | Handler Method | Query / Request Body | Success Status & Response Shape |
|---|---|---|---|---|
| `GET` | `/api/v1/me/notifications` | `ListNotifications` | `?unread_only=<bool>&page=<int>&per_page=<int>` | `200 OK` -> `httputil.ListResponse[repository.NotificationItem]` (`{ items, pagination }`) |
| `GET` | `/api/v1/me/notifications/unread-count` | `UnreadCount` | None | `200 OK` -> `UnreadCountResponse` (`{ unread_count }`) |
| `POST` | `/api/v1/me/notifications/{id}/read` | `MarkRead` | Path `{id}` UUID | `204 No Content` |
| `POST` | `/api/v1/me/notifications/read-all` | `MarkAllRead` | None | `200 OK` -> `MarkAllReadResponse` (`{ marked_count }`) |
| `GET` | `/api/v1/me/notification-preferences` | `GetPreferences` | None | `200 OK` -> `repository.NotificationPreferences` (`{ user_id, email_enabled }`) |
| `PUT` | `/api/v1/me/notification-preferences` | `UpdatePreferences` | `{"email_enabled": <bool>}` (max `4 KiB`) | `200 OK` -> `repository.NotificationPreferences` (`{ user_id, email_enabled }`) |
| `GET` | `/api/v1/me/course-follows` | `ListCourseFollows` | `?page=<int>&per_page=<int>` | `200 OK` -> `httputil.ListResponse[repository.CourseFollowItem]` (`{ items, pagination }`) |
| `PUT` | `/api/v1/courses/{id}/follow` | `FollowCourse` | Path `{id}` UUID | `204 No Content` |
| `DELETE` | `/api/v1/courses/{id}/follow` | `UnfollowCourse` | Path `{id}` UUID | `204 No Content` |

- **`ListNotifications` (`NOTF1`, `NOTF5`, `PER4`)**:
  - Extracts `actor` via `actorOrUnauthorized`.
  - Parses optional `unread_only` query parameter via `parseOptionalBoolQuery(r, "unread_only")` (`false` when absent/empty; returns `*db.AppError` `400 validation_error` on invalid values such as `"maybe"`).
  - Parses pagination via `httputil.ParsePagination(r, 20, 100)`.
  - Calls `h.svc.ListNotifications(r.Context(), actor, unreadOnly, perPage, offset)`, normalizes `nil` slice to `[]repository.NotificationItem{}`, computes `HasMore: int64(offset)+int64(len(items)) < total`, and writes `200 OK` with `httputil.ListResponse[repository.NotificationItem]`.
- **`UnreadCount` (`NOTF5`)**:
  - Extracts `actor`, calls `h.svc.UnreadCount(r.Context(), actor)`, and writes `200 OK` JSON `UnreadCountResponse{UnreadCount: count}`.
- **`MarkRead` (`NOTF5`)**:
  - Extracts `actor`, parses `{id}` via `httputil.ParseUUIDParam(r, "id")`, calls `h.svc.MarkRead(r.Context(), actor, notificationID)`, and writes `204 No Content` via `httputil.WriteNoContent(w)`.
- **`MarkAllRead` (`NOTF5`)**:
  - Extracts `actor`, calls `h.svc.MarkAllRead(r.Context(), actor)`, and writes `200 OK` JSON `MarkAllReadResponse{MarkedCount: marked}`.
- **`GetPreferences` (`NOTF6`)**:
  - Extracts `actor`, calls `h.svc.GetPreferences(r.Context(), actor)`, and writes `200 OK` JSON `repository.NotificationPreferences`.
- **`UpdatePreferences` (`NOTF6`)**:
  - Extracts `actor`, strictly decodes `service.UpdatePreferencesInput` via `httputil.DecodeJSON(w, r, &input, 4<<10)` (rejects unknown fields and missing/non-JSON bodies), calls `h.svc.UpdatePreferences(r.Context(), actor, input)`, and writes `200 OK` JSON `repository.NotificationPreferences`.
- **`ListCourseFollows` (`NOTF4`, `PER4`)**:
  - Extracts `actor`, parses pagination via `httputil.ParsePagination(r, 20, 100)`, calls `h.svc.ListCourseFollows(r.Context(), actor, perPage, offset)`, normalizes `nil` slice to `[]repository.CourseFollowItem{}`, computes `HasMore: int64(offset)+int64(len(items)) < total`, and writes `200 OK` with `httputil.ListResponse[repository.CourseFollowItem]`.
- **`FollowCourse` / `UnfollowCourse` (`NOTF4`)**:
  - Extracts `actor`, parses `{id}` via `httputil.ParseUUIDParam(r, "id")`, calls `h.svc.FollowCourse` or `h.svc.UnfollowCourse`, and writes `204 No Content`.

## DB Tables & Columns Touched
None directly in handler; delegates through `NotificationService` -> `NotificationRepo` (`services/moderation-search/internal/repository/notification_repo.go`) to:
- `public.notifications` (`id`, `user_id`, `event_id`, `kind`, `created_at`, `read_at`)
- `public.notification_preferences` (`user_id`, `email_enabled`)
- `public.course_follows` (`user_id`, `course_id`, `created_at`)
- `public.event_outbox` (`id`, `topic`, `entity_id`, `payload`), `public.resources` (`id`, `offering_id`, `title`), `public.course_offerings` (`id`, `course_id`), `public.courses` (`id`, `school_id`, `code`, `title`, `is_active`), `public.schools` (`id`, `abbreviation`).

## Error Handling
- Missing `Actor` returns `401 unauthorized` via `actorOrUnauthorized`.
- Invalid UUID path params, invalid `unread_only`, bad pagination (`page < 1`), malformed/empty/unknown-field JSON, wrong `Content-Type`, or payload `> 4 KiB` return `400`/`413`/`415` via `httputil.WriteAppError`.
- Service/DB errors propagate via `httputil.WriteAppError`:
  - `403`: incomplete, unverified, or suspended profile (`forbidden` / `profile_incomplete` / `account_suspended`).
  - `404 not_found`: missing or foreign `notificationID` (prevents IDOR), or unknown `courseID`.
  - `422 validation_error`: omitted `email_enabled` (`{}`), `uuid.Nil`, or inactive course (`courses.is_active = false`).
  - `500`/`503`: masked safely (`SEC6`).

## Config / Env Vars
- None directly.

## Test Notes
- Handler unit tests (`notification_test.go` using `net/http/httptest` and mock `NotificationServicer`):
  - All 9 endpoints return `401 unauthorized` when `Actor` is missing from context.
  - `ListNotifications` returns `400 validation_error` on `?unread_only=maybe`, forwards `unreadOnly=true`, and serializes empty results as `{"items": [], "pagination": {...}}` with accurate `has_more`.
  - `UnreadCount` and `MarkAllRead` return exact `{"unread_count": ...}` and `{"marked_count": ...}` JSON keys.
  - `MarkRead` rejects non-UUID `{id}` (`400`), propagates `404 not_found` for foreign notifications, and returns `204 No Content` on success.
  - `UpdatePreferences` rejects unknown JSON fields (`400`), rejects `{}` with `422 validation_error`, and returns `{"user_id": ..., "email_enabled": false}`.
  - `FollowCourse` / `UnfollowCourse` reject invalid `{id}` (`400`), return `204 No Content` on success, and propagate `404`/`422` for missing/inactive courses.
