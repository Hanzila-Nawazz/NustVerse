# `frontend/src/lib/domain/notifications.ts`

## Purpose and exports
Server-only `notifications` module. Export `operations` with the following asynchronous methods, each
`(ctx: RequestContext, input: validated operation input): Promise<documented response DTO or void>`.
RequestContext contains requestId, verified Actor (unless public), abort signal and injected dependencies;
raw request/cookies are never stored globally. Import shared DTOs/validation, db transaction helpers,
Auth, storage, Redis and NATS only as needed. Route handlers perform HTTP serialization.

- `notifications` (GET /api/v1/me/notifications): Own public.notifications joined to event_outbox; allowlist payload fields, missing/hidden resources produce unavailable notice without private title. Return 200 ListResponse<NotificationItem>. Jobs: none.
- `unreadCount` (GET /api/v1/me/notifications/unread-count): Own notifications read_at IS NULL. Return 200 UnreadCountResponse. Jobs: none.
- `readNotification` (POST /api/v1/me/notifications/{id}/read): Own-row idempotent update coalesce(read_at,now()); cross-user 404. Return 200 {id:uuid,read_at:timestamp}. Jobs: none.
- `readAllNotifications` (POST /api/v1/me/notifications/read-all): Update only caller unread notifications. Return 200 MarkAllReadResponse. Jobs: none.
- `getPreferences` (GET /api/v1/me/notification-preferences): Read public.notification_preferences, default email_enabled true without mutating GET. email_to is the address in use and addresses lists every NUST address of the student. Return 200 NotificationPreferences. Jobs: none.
- `putPreferences` (PUT /api/v1/me/notification-preferences): Upsert own email_enabled and, when sent, email_to, which must be a verified address of the student (422 otherwise). Return 200 NotificationPreferences. Jobs: none.
- `listFollows` (GET /api/v1/me/course-follows): Own public.course_follows with courses. Return 200 ListResponse<CourseFollowItem>. Jobs: none.
- `follow` (PUT /api/v1/courses/{id}/follow): Insert public.course_follows idempotently for active course. Return 200 {course_id:uuid,following:true}. Jobs: none.
- `unfollow` (DELETE /api/v1/courses/{id}/follow): Delete own public.course_follows idempotently. Return 200 {course_id:uuid,following:false}. Jobs: none.

## Authorization and persistence
All actor identifiers come from validated JWT sub and current DB status, never request fields.
Recheck active profile, platform role, course scope and ownership inside write transactions; read endpoints
also enforce their guard. Use public table/helper names exactly as migrations define them. All SQL parameters
bound, all sorts/tables selected from compile-time allowlists; lock order consistent for concurrent operations.
Lock resource before revision/file/session and mutations; append audit within the same transaction as admin
or moderation changes. No service_role or database-owner workaround for closed grants.
Never expose signed URLs, auth.user email or storage identifiers through generic DTO spread.

## Errors, env and tests
Use AppError codes from ENDPOINTS; SQLSTATE 42501 maps forbidden, 23505 conflict, 23514 validation,
P0002 not_found; P0001 business helpers use operation-specific explicit mapping, never raw exception text.
Read config through lib/config only. Test using dependency injection and local PostgreSQL fixtures:
all operations success, every guard boundary, invalid state, rollback, repeat submissions and races;
validate exact output schemas. This module participates in >=60% API coverage across all source.
