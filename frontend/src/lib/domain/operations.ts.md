# `frontend/src/lib/domain/operations.ts`

## Purpose and exports
Server-only `operations` module. Export `operations` with the following asynchronous methods, each
`(ctx: RequestContext, input: validated operation input): Promise<documented response DTO or void>`.
RequestContext contains requestId, verified Actor (unless public), abort signal and injected dependencies;
raw request/cookies are never stored globally. Import shared DTOs/validation, db transaction helpers,
Auth, storage, Redis and NATS only as needed. Route handlers perform HTTP serialization.

- `healthz` (GET /api/v1/healthz): Process only, never dependency calls. Return 200 {status:"ok"}. Jobs: none.
- `readyz` (GET /api/v1/readyz): Bounded DB/Redis/NATS/private MinIO dependency checks; no credentials in response. Return 200 {status:"ready"} or 503 {status:"unready"}. Jobs: none.
- `openapi` (GET /api/v1/openapi.json): Return generated complete registry; stable operation IDs, bearer auth, all DTOs/statuses/examples; no build-time network. Return 200 OpenAPI 3.1 JSON. Jobs: none.
- `swagger` (GET /api/v1/docs): Serve Swagger UI as route-handler HTML with locally bundled swagger-ui-dist JS/CSS, spec /api/v1/openapi.json; escape inline closing tags and CSP nonce. No application page/layout. Return 200 text/html Swagger UI. Jobs: none.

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
