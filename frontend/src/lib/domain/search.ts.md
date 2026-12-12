# `frontend/src/lib/domain/search.ts`

## Purpose and exports
Server-only `search` module. Export `operations` with the following asynchronous methods, each
`(ctx: RequestContext, input: validated operation input): Promise<documented response DTO or void>`.
RequestContext contains requestId, verified Actor (unless public), abort signal and injected dependencies;
raw request/cookies are never stored globally. Import shared DTOs/validation, db transaction helpers,
Auth, storage, Redis and NATS only as needed. Route handlers perform HTTP serialization.

- `search` (GET /api/v1/search): app_private.search_resources for nonempty q, hydrate ordered cards; empty q uses parameterized published-only query with same combined filters and relevance boosts. 20/page fixed, q<=200, page<=500. Optional no-result logging never stores actor/IP. Every ranked row carries `match_total` (window count before LIMIT, migration 20261212000500), which fills pagination.total; has_more = page*20 < total. A page past the end returns no rows, no total and has_more false. Return 200 ListResponse<SearchResultItem>. Jobs: none.
- `suggestions` (GET /api/v1/search/suggestions): app_private.search_suggestions(query_text,actor); <2 chars empty items, at most 10, active catalogue only. Return 200 ItemsResponse<SearchSuggestion>. Jobs: none.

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

## Runtime settings

The current PostgreSQL snapshot supplies page size, suggestions, fallback threshold and rank weights. Empty-query ranking uses the same boosts as text search. Next reads search.log_empty to enable no-result logging.
