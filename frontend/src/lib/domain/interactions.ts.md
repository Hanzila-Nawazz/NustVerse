# `frontend/src/lib/domain/interactions.ts`

## Purpose and exports
Server-only `interactions` module. Export `operations` with the following asynchronous methods, each
`(ctx: RequestContext, input: validated operation input): Promise<documented response DTO or void>`.
RequestContext contains requestId, verified Actor (unless public), abort signal and injected dependencies;
raw request/cookies are never stored globally. Import shared DTOs/validation, db transaction helpers,
Auth, storage, Redis and NATS only as needed. Route handlers perform HTTP serialization.

- `listBookmarks` (GET /api/v1/me/bookmarks): Own public.bookmarks joined to published resources only. Return 200 ListResponse<BookmarkItem>. Jobs: none.
- `addBookmark` (PUT /api/v1/resources/{id}/bookmark): Use public.bookmarks primary key(user_id,resource_id), parameterized insert ON CONFLICT DO NOTHING or own-row delete; serialize on resource. Repeated requests idempotent; inserts require published. Deletion may remove own row after hiding; never leak hidden details. Return 200 BookmarkStatusResponse. Jobs: none.
- `removeBookmark` (DELETE /api/v1/resources/{id}/bookmark): Use public.bookmarks primary key(user_id,resource_id), parameterized insert ON CONFLICT DO NOTHING or own-row delete; serialize on resource. Repeated requests idempotent; inserts require published. Deletion may remove own row after hiding; never leak hidden details. Return 200 BookmarkStatusResponse. Jobs: none.
- `addHelpful` (PUT /api/v1/resources/{id}/helpful): Use public.helpful_votes primary key(user_id,resource_id), parameterized insert ON CONFLICT DO NOTHING or own-row delete; serialize on resource. Repeated requests idempotent; inserts require published. Deletion may remove own row after hiding; never leak hidden details. Return 200 HelpfulVoteResult. Jobs: none.
- `removeHelpful` (DELETE /api/v1/resources/{id}/helpful): Use public.helpful_votes primary key(user_id,resource_id), parameterized insert ON CONFLICT DO NOTHING or own-row delete; serialize on resource. Repeated requests idempotent; inserts require published. Deletion may remove own row after hiding; never leak hidden details. Return 200 HelpfulVoteResult. Jobs: none.
- `reportResource` (POST /api/v1/resources/{id}/reports): Validate six ReportCategory values; other needs details. Encode category and bounded details into public.resource_reports.reason text, no invented category column. Primary key user/resource; duplicate 409. Reporting your own upload is 403 own_resource. Third distinct open (unresolved) report atomically hides via trigger with audit/search removal. Return 201 ReportResult. Jobs: notification-worker via resource.status_changed if hidden.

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
