# Blueprint: `services/moderation-search/internal/repository/moderation.go`

## Purpose

Data-access layer for moderation operations in the **moderation-search** service.
Implements the `ModerationRepository` interface declared in
`services/moderation-search/internal/service/moderation.go`.

All queries execute via the service-role `pgxpool.Pool` (bypasses RLS; see
`services/pkg/db/pool.go`). Catalogue request and audit log queries also reside here
(as opposed to a separate repository file) because they are only ever accessed through
the moderation workflow.

Responsibilities:
- **Queue listing**: query `moderation_queue` view joined to `moderator_scopes` /
  `programme_courses` for scoped moderators; full view for administrators.
  Keyset-paginated on `(pending_since ASC, resource_id ASC)` (oldest-first per MOD2).
- **Resource review**: call `app_private.review_resource(actor, resource, decision, reason)`.
  Map ERRCODE 42501 → `pkgerr.ErrForbidden`; other DB exceptions → `pkgerr.ErrConflict`
  or wrapped errors.
- **Catalogue request listing**: query `catalogue_requests` with status filter and
  programme-scope join for moderators.
- **Catalogue request review**: call
  `app_private.review_catalogue_request(actor, request, decision, reason, resolved_id)`.
- **Audit log read**: SELECT from `audit_log` for a given `entity_type` / `entity_id`,
  newest-first, keyset-paginated on `(created_at DESC, id DESC)`.

---

## Package

```go
package repository
```

---

## Imports

```go
import (
    "context"
    "errors"
    "fmt"

    "github.com/jackc/pgconn"
    "github.com/jackc/pgx/v5"
    "github.com/jackc/pgx/v5/pgxpool"
    "github.com/nustverse/moderation-search/internal/model" // model/moderation.go
    pkgerr "github.com/nustverse/services/pkg/errors"       // services/pkg/errors/errors.go
)
```

---

## Exports

### Repository type

```go
// ModerationRepo implements service.ModerationRepository using pgx/v5.
type ModerationRepo struct {
    db *pgxpool.Pool
}

// NewModerationRepo creates a ModerationRepo.
func NewModerationRepo(db *pgxpool.Pool) *ModerationRepo
```

### Methods

```go
// ListQueue returns QueueItems the actor may review, oldest-pending-since first.
// role "administrator" sees all pending_review resources.
// role "moderator" sees only resources whose course is in one of the actor's
// moderator_scopes programmes.
// cursor is the last-seen resource UUID (empty string = start from beginning).
// limit is clamped to [1, 50].
func (r *ModerationRepo) ListQueue(
    ctx context.Context,
    actorID, role, cursor string,
    limit int,
) ([]*model.QueueItem, error)

// ReviewResource calls app_private.review_resource with the given parameters.
// Returns pkgerr.ErrForbidden on ERRCODE 42501 (scope, self-approval, escalation rules).
// Returns pkgerr.ErrConflict on invalid state transition (DB RAISE EXCEPTION without code).
// Returns pkgerr.ErrNotFound if the resource does not exist (pgx.ErrNoRows via STRICT).
func (r *ModerationRepo) ReviewResource(
    ctx context.Context,
    actorID, resourceID, decision, reason string,
) error

// ListCatalogueRequests returns catalogue requests the actor may act on.
// statusFilter: "pending_moderator" for moderators, "pending_admin" for admins.
// Moderator scope is enforced via JOIN to moderator_scopes.
// cursor is the last-seen request UUID (empty = beginning).
// limit is clamped to [1, 50].
func (r *ModerationRepo) ListCatalogueRequests(
    ctx context.Context,
    actorID, role, statusFilter, cursor string,
    limit int,
) ([]*model.CatalogueRequestItem, error)

// ReviewCatalogueRequest calls app_private.review_catalogue_request.
// resolvedID may be empty string when decision != "approved".
// Returns pkgerr.ErrForbidden on ERRCODE 42501.
func (r *ModerationRepo) ReviewCatalogueRequest(
    ctx context.Context,
    actorID, requestID, decision, reason, resolvedID string,
) error

// ListAuditLog returns audit_log rows for a given entity, newest first.
// cursor is the last-seen entry UUID (empty = most recent first).
// limit is clamped to [1, 50].
func (r *ModerationRepo) ListAuditLog(
    ctx context.Context,
    entityType, entityID, cursor string,
    limit int,
) ([]*model.AuditEntry, error)
```

---

## SQL queries

### `ListQueue` (moderator)

```sql
-- Keyset pagination: (pending_since, resource_id) for stable oldest-first order.
SELECT q.resource_id, q.course_id, q.pending_since, q.escalation_at
FROM public.moderation_queue q
WHERE EXISTS (
    SELECT 1 FROM public.moderator_scopes s
    JOIN public.programme_courses pc ON pc.programme_id = s.programme_id
    WHERE s.user_id = $1 AND pc.course_id = q.course_id
)
AND ($3::uuid IS NULL OR (q.pending_since, q.resource_id) > (
    SELECT pending_since, id FROM public.resources WHERE id = $3
))
ORDER BY q.pending_since ASC, q.resource_id ASC
LIMIT $2;
-- $1 = actorID, $2 = limit, $3 = cursor resource UUID (NULL if first page)
```

### `ListQueue` (administrator)

```sql
SELECT resource_id, course_id, pending_since, escalation_at
FROM public.moderation_queue
WHERE ($3::uuid IS NULL OR (pending_since, resource_id) > (
    SELECT pending_since, id FROM public.resources WHERE id = $3
))
ORDER BY pending_since ASC, resource_id ASC
LIMIT $2;
```

### `ReviewResource`

```sql
SELECT app_private.review_resource($1::uuid, $2::uuid, $3, $4);
-- $1 = actorID, $2 = resourceID, $3 = decision, $4 = reason (NULL if not required)
```

### `ListCatalogueRequests` (moderator, `pending_moderator`)

```sql
SELECT cr.id, cr.requester_id, cr.programme_id, cr.kind,
       cr.proposed_name, cr.proposed_code, cr.status,
       cr.resource_id, cr.created_at
FROM public.catalogue_requests cr
WHERE cr.status = 'pending_moderator'
  AND EXISTS (
      SELECT 1 FROM public.moderator_scopes s
      WHERE s.user_id = $1 AND s.programme_id = cr.programme_id
  )
  AND ($3::uuid IS NULL OR (cr.created_at, cr.id) > (
      SELECT created_at, id FROM public.catalogue_requests WHERE id = $3
  ))
ORDER BY cr.created_at ASC, cr.id ASC
LIMIT $2;
```

### `ReviewCatalogueRequest`

```sql
SELECT app_private.review_catalogue_request($1::uuid, $2::uuid, $3, $4, $5::uuid);
-- $5 = resolvedID (NULL when not approved)
```

### `ListAuditLog`

```sql
SELECT id, actor_id, entity_type, entity_id, action, reason, details, created_at
FROM public.audit_log
WHERE entity_type = $1 AND entity_id = $2::uuid
  AND ($4::uuid IS NULL OR (created_at, id) < (
      SELECT created_at, id FROM public.audit_log WHERE id = $4
  ))
ORDER BY created_at DESC, id DESC
LIMIT $3;
-- $4 = cursor UUID (NULL = most recent first)
```

---

## DB tables / views touched

| Table / View | Columns | Operation |
|---|---|---|
| `moderation_queue` (view) | `resource_id`, `course_id`, `pending_since`, `escalation_at` | SELECT |
| `resources` | `id`, `status`, `uploader_id`, `offering_id`, `pending_since` | UPDATE via `app_private.review_resource`; SELECT for cursor join |
| `audit_log` | `id`, `actor_id`, `entity_type`, `entity_id`, `action`, `reason`, `details`, `created_at` | SELECT; INSERT via `app_private.review_resource` / `review_catalogue_request` |
| `catalogue_requests` | `id`, `requester_id`, `programme_id`, `kind`, `proposed_name`, `proposed_code`, `status`, `resource_id`, `resolved_course_id`, `resolved_instructor_id`, `resolved_term_id`, `resolved_resource_type_id`, `reviewed_by`, `reviewed_at`, `review_reason`, `created_at` | SELECT, UPDATE via `app_private.review_catalogue_request` |
| `moderator_scopes` | `user_id`, `programme_id` | SELECT (scope filter) |
| `programme_courses` | `programme_id`, `course_id` | SELECT (scope join for queue) |

All via service-role pool; RLS bypassed.

---

## Error mapping

```go
func mapModerationErr(err error) error {
    var pgErr *pgconn.PgError
    if errors.As(err, &pgErr) {
        switch pgErr.Code {
        case "42501":
            return pkgerr.ErrForbidden
        case "23505":
            return pkgerr.ErrConflict
        }
        // Other DB-raised exceptions (invalid transition, missing reason, etc.)
        return fmt.Errorf("%w: %s", pkgerr.ErrConflict, pgErr.Message)
    }
    if errors.Is(err, pgx.ErrNoRows) {
        return pkgerr.ErrNotFound
    }
    return err
}
```

| PostgreSQL condition | Go error |
|---|---|
| ERRCODE `42501` (self-approval, scope, escalation) | `pkgerr.ErrForbidden` |
| ERRCODE `23505` (unique violation) | `pkgerr.ErrConflict` |
| `RAISE EXCEPTION` without code (invalid transition) | `pkgerr.ErrConflict` with message |
| `pgx.ErrNoRows` (resource / request not found) | `pkgerr.ErrNotFound` |
| Other | wrapped error |

---

## Connections to other files

| File | Relationship |
|---|---|
| `services/moderation-search/internal/service/moderation.go` | Declares `ModerationRepository`; this is the concrete implementation |
| `services/moderation-search/internal/model/moderation.go` | `QueueItem`, `CatalogueRequestItem`, `AuditEntry` structs |
| `services/moderation-search/cmd/main.go` | Calls `NewModerationRepo(pool)` and injects it |
| `services/pkg/db/pool.go` | Provides `*pgxpool.Pool` |
| `services/pkg/errors/errors.go` | Sentinel errors |
| `services/moderation-search/go.mod` | Module: `github.com/nustverse/moderation-search`; declares `pgx/v5` |

---

## Config / env vars

None consumed directly. Pool DSN from `DATABASE_URL` via `services/pkg/config/config.go`.

---

## Test notes

- **Unit — `ListQueue` moderator scope**: seed a resource in `pending_review` for a course
  in moderator's programme; assert it appears. Seed another for an out-of-scope course;
  assert it does NOT appear.
- **Unit — `ListQueue` admin**: seed two pending resources for different courses; assert
  both appear regardless of `moderator_scopes`.
- **Unit — `ListQueue` pagination**: seed 25 resources; list with limit=20; get cursor
  from last item; call again; assert 5 more and no overlap.
- **Unit — `ReviewResource` happy path**: set resource to `pending_review`; call with
  `decision="published"`; assert resource status changed and audit_log entry exists.
- **Unit — `ReviewResource` self-approval**: use uploader UUID as actor; assert
  `pkgerr.ErrForbidden`.
- **Unit — `ReviewResource` invalid transition**: resource in `draft`; call with
  `decision="published"`; assert `pkgerr.ErrConflict`.
- **Unit — `ReviewCatalogueRequest` moderator to pending_admin**: assert status updated
  and audit log entry exists.
- **Unit — `ListAuditLog`**: insert 2 audit entries; list; assert newest first.
- Run against local PostgreSQL (migrations 20261125000400 + 20261125001100 applied).
- Coverage target ≥ 60% (MNT2).
