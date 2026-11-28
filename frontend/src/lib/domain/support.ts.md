# `frontend/src/lib/domain/support.ts`

## Purpose and exports
Server-only `support` module. Export `operations` with the following asynchronous methods, each
`(ctx: RequestContext, input: validated operation input): Promise<documented response DTO or void>`.
RequestContext contains requestId, verified Actor (unless public), abort signal and injected dependencies;
raw request/cookies are never stored globally. Import shared DTOs/validation, db transaction helpers,
Auth, storage, Redis and NATS only as needed. Route handlers perform HTTP serialization.

- `createSupport` (POST /api/v1/me/support-requests): Insert public.support_requests for actor. category batch_correction requires requested_year and used self-correction; others forbid requested_year. One pending batch request enforced by unique index. Profile must exist; suspended users may appeal. Return 201 SupportRequest. Jobs: none.
- `listMySupport` (GET /api/v1/me/support-requests): Own public.support_requests only, include review_reason, never another requester private text. Return 200 ListResponse<SupportRequest>. Jobs: none.
- `adminSupport` (GET /api/v1/admin/support-requests): Read public.support_requests with private requester name/email available to admin only. Return 200 ListResponse<SupportRequestAdminView>. Jobs: none.
- `reviewSupport` (POST /api/v1/admin/support-requests/{id}/review): app_private.review_support_request(actor,request_uuid,approve,reason); approved batch correction updates profile without consuming self-change; all decisions need reason; already reviewed 409; invalidate affected profile cache. Return 200 SupportRequest. Jobs: none.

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

## API core phase clarification
API core phase implements createSupport and listMySupport for verified existing profiles, including suspended-account appeals. Administrative support review and listing are now implemented in domain/admin.ts.

## API features ownership
Administrative adminSupport and reviewSupport operations are implemented in domain/admin.ts, sharing
its global account-write serialization and audits. This module continues to own createSupport/listMySupport.

## School change requests (29 November 2026)
createSupport also accepts category school_change, required requested_school_id and a typed nonblank reason; requested_year is forbidden. Other categories forbid requested_school_id. Return requested_school_id in own/admin request views. The database captures the verified domain and enforces one pending school request per user; duplicate pending requests return 409 conflict. Existing-profile and suspended appeal rules remain. reviewSupport grants an immutable school_change_overrides record only on approval, in the same transaction as the support decision and audit. Approval does not choose a programme; the student next uses PUT /me/profile. Rejection adds no grant. Changed email domain returns 409 school_change_domain_changed and requires a new request.
