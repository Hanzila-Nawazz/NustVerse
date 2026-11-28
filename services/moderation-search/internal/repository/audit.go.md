# `services/moderation-search/internal/repository/audit.go`

## Purpose
Read-only PostgreSQL repository for querying the immutable, append-only `public.audit_log` table (`ADM4`, `MOD1`, `MOD6`, `PER4`, `20261125000400`). Supports filtered, paginated audit log queries and per-resource moderation/lifecycle history while enforcing moderator course-scoping (`app_private.can_moderate_course`) and never issuing `INSERT`, `UPDATE`, `DELETE`, or `TRUNCATE` statements.

**Architectural & Contradiction Reconciliation**:
- **Canonical ownership alongside `services/identity-catalogue/internal/repository/admin_repo.go` and `services/moderation-search/internal/repository/moderation_repo.go`**:
  - In the expanded canonical blueprint, administrator-wide audit log listing (`GET /api/v1/admin/audit-logs`) is owned by `services/identity-catalogue/internal/repository/admin_repo.go` (`AdminRepo.ListAuditLogs`), and per-resource audit history is embedded inside `ModerationResourceDetail.AuditHistory` in `services/moderation-search/internal/repository/moderation_repo.go`.
  - This repository backs `services/moderation-search/internal/handler/audit.go` (`AuditHandler` -> `AuditServicer`) when standalone `GET /api/v1/moderation/resources/{id}/history` or compatibility `audit_log` reads are wired inside `moderation-search`.
- **Fixes 5 contradictions from the earlier thin stub (`20261125000400_create_moderation.sql`)**:
  1. **Exact SQL column names (`entity_type`, `entity_id`, `details`)**: Replaces non-existent `target_type` / `target_id` with `public.audit_log` columns **`id`**, **`actor_id`**, **`entity_type`**, **`entity_id`**, **`action`**, **`reason`**, **`details`**, **`created_at`**.
  2. **Canonical DTOs matching `handler/audit.go` & `admin_repo.go`**: Replaces `[]*model.AuditEntry, int, error` (which omitted `details` and `actor_name`) with `[]AuditLogEntry, int64, error` using `AuditLogFilter` (`ActorID`, `EntityType`, `EntityID`, `Action`, `Limit`, `Offset`) and `AuditLogEntry` (`ID`, `ActorID`, `ActorName`, `EntityType`, `EntityID`, `Action`, `Reason`, `Details`, `CreatedAt`).
  3. **Uses `services/pkg/db` (`*db.Pool`, `WithReadTx`, `MapPGError`)**: Replaces bare `*pgxpool.Pool` and deprecated `pkg/errors`.
  4. **`LEFT JOIN public.profiles` for system actions (`20261125000500`)**: `actor_id` is `NULL` for system-generated entries (such as 3-distinct-report automatic hiding via `app_private.hide_after_reports()` and file-check worker rejections). Using `LEFT JOIN` guarantees system audit rows are never dropped.
  5. **Scoped moderator lookup for `ListResourceHistory` (`MOD1`, `ADM3`)**: Exposes `LookupResourceCourse(ctx, resourceID)` (or enforces `can_moderate_course` cleanly) so non-admin moderators cannot read audit logs for courses outside their `moderator_scopes` or bypass scope on deleted resources.

## Imports
- `context`
- `encoding/json`
- `errors`
- `fmt`
- `net/http`
- `strings`
- `time`
- `github.com/google/uuid`
- `github.com/jackc/pgx/v5`
- `github.com/nustverse/nustverse/services/pkg/db`

## Exports
```go
package repository

type AuditLogFilter struct {
	ActorID    *uuid.UUID
	EntityType *string
	EntityID   *uuid.UUID
	Action     *string
	Limit      int
	Offset     int
}

type AuditLogEntry struct {
	ID         uuid.UUID       `json:"id"`
	ActorID    *uuid.UUID      `json:"actor_id,omitempty"`
	ActorName  *string         `json:"actor_name,omitempty"`
	EntityType string          `json:"entity_type"`
	EntityID   uuid.UUID       `json:"entity_id"`
	Action     string          `json:"action"`
	Reason     *string         `json:"reason,omitempty"`
	Details    json.RawMessage `json:"details"`
	CreatedAt  time.Time       `json:"created_at"`
}

type AuditRepository interface {
	ListAuditLogs(ctx context.Context, filter AuditLogFilter) ([]AuditLogEntry, int64, error)
	ListResourceHistory(ctx context.Context, resourceID uuid.UUID) ([]AuditLogEntry, error)
	CanModeratorViewResourceHistory(ctx context.Context, actorID, resourceID uuid.UUID) (bool, error)
}

type AuditRepo struct {
	pool *db.Pool
}

func NewAuditRepo(pool *db.Pool) *AuditRepo
func (r *AuditRepo) ListAuditLogs(ctx context.Context, filter AuditLogFilter) ([]AuditLogEntry, int64, error)
func (r *AuditRepo) ListResourceHistory(ctx context.Context, resourceID uuid.UUID) ([]AuditLogEntry, error)
func (r *AuditRepo) CanModeratorViewResourceHistory(ctx context.Context, actorID, resourceID uuid.UUID) (bool, error)
```

Internal helpers:
```go
func normalizeJSONDetails(raw []byte) json.RawMessage
func scanAuditLogRows(rows pgx.Rows, withTotal bool) ([]AuditLogEntry, int64, error)
```

## Connections to Other Files
- Uses `db.Pool` (`WithReadTx`, `MapPGError`) from `services/pkg/db/postgres.go`.
- Consumed by `services/moderation-search/internal/handler/audit.go` (via an `AuditServicer` implementation in `services/moderation-search/internal/service/`).
- Complements `services/moderation-search/internal/repository/moderation_repo.go` (which embeds resource audit history inside `GetModerationDetail`) and mirrors `AuditLogEntry` / `AuditLogFilter` in `services/identity-catalogue/internal/repository/admin_repo.go`.
- Reads rows written atomically by `app_private.review_resource`, `app_private.review_catalogue_request`, `app_private.hide_after_reports`, `app_private.review_support_request`, `worker-file-check` (`check_repo.go`), `ModerationRepo.PermanentlyDeleteResource`, and `AdminRepo.*`.

## Endpoints / Logic Owned
*(Repository layer — owns no HTTP routes directly; executes read-only PostgreSQL queries.)*

- **`ListAuditLogs` (`ADM4`, `PER4`)**:
  - Clamps `Limit` (`default 20`, `max 100`) and `Offset` (`>= 0`).
  - Executes inside `r.pool.WithReadTx` using parameterized filters (`$1`..`$6`):
    ```sql
    SELECT a.id, a.actor_id, p.display_name AS actor_name,
           a.entity_type, a.entity_id, a.action, a.reason, a.details, a.created_at,
           count(*) OVER() AS total_count
    FROM public.audit_log a
    LEFT JOIN public.profiles p ON p.id = a.actor_id
    WHERE ($1::uuid IS NULL OR a.actor_id = $1)
      AND ($2::text IS NULL OR a.entity_type = $2)
      AND ($3::uuid IS NULL OR a.entity_id = $3)
      AND ($4::text IS NULL OR a.action = $4)
    ORDER BY a.created_at DESC, a.id DESC
    LIMIT $5 OFFSET $6
    ```
  - When zero rows match an offset past end of list (`Offset > 0`), runs fallback `SELECT count(*) FROM public.audit_log a WHERE ...` so `total` stays accurate.
  - Initializes `items := []AuditLogEntry{}` (never returns `nil` slice).
- **`ListResourceHistory` (`MOD6`, `ADM4`)**:
  - Executes inside `r.pool.WithReadTx` utilizing index `audit_entity_idx (entity_type, entity_id, created_at DESC)`:
    ```sql
    SELECT a.id, a.actor_id, p.display_name AS actor_name,
           a.entity_type, a.entity_id, a.action, a.reason, a.details, a.created_at
    FROM public.audit_log a
    LEFT JOIN public.profiles p ON p.id = a.actor_id
    WHERE a.entity_type = 'resource' AND a.entity_id = $1
    ORDER BY a.created_at DESC, a.id DESC
    ```
  - Returns all lifecycle entries (`pending_review`, `published`, `changes_requested`, `rejected`, `check_failed`, `hidden`, `archived`, `permanently_deleted`), including system actions (`actor_id IS NULL`).
- **`CanModeratorViewResourceHistory` (`MOD1`)**:
  - Executes inside `r.pool.WithReadTx`:
    ```sql
    SELECT app_private.can_moderate_course($1, o.course_id)
    FROM public.resources r
    JOIN public.course_offerings o ON o.id = r.offering_id
    WHERE r.id = $2
    ```
  - Returns `(false, &db.AppError{HTTPStatus: http.StatusNotFound, Code: "not_found", Message: "Resource not found"})` when `pgx.ErrNoRows` (resource missing, never attached to an offering, or permanently deleted under `ADM3`, preventing non-admin moderators from probing deleted resource IDs).
  - Returns `(allowed, nil)` otherwise (`false` causes service layer to return `403 forbidden`).

## DB Tables & Columns Touched
- `public.audit_log` (`id`, `actor_id`, `entity_type`, `entity_id`, `action`, `reason`, `details`, `created_at`) — `SELECT` only (`audit_append_only` trigger forbids `UPDATE`/`DELETE`/`TRUNCATE`).
- `public.profiles` (`id`, `display_name`) — `LEFT JOIN` for `actor_name` (never selects private email or suspension fields).
- `public.resources` (`id`, `offering_id`) and `public.course_offerings` (`id`, `course_id`) — `SELECT` only for moderator scope check.
- Calls `app_private.can_moderate_course(uuid, uuid)` (`20261125000400`).

## Error Handling
- Read-only queries run inside `r.pool.WithReadTx`, enforcing PostgreSQL `READ ONLY` transaction safety at the DB connection level.
- Translates unexpected SQL errors via `db.MapPGError(err)` (`503` for transient `40001`/`40P01`, `500` masked for internal failures; `SEC6`).
- Normalizes `nil` or empty `details` bytes to `json.RawMessage("{}")` so JSON marshaling never fails.
- Returns explicit `404 not_found` `*db.AppError` in `CanModeratorViewResourceHistory` when `pgx.ErrNoRows` occurs (or when `r.offering_id` is `NULL`, e.g., an unsubmitted draft with no offering yet).

## Config / Env Vars
- None directly; receives `*db.Pool` configured via `DATABASE_URL` and `DB_STATEMENT_TIMEOUT` in `services/moderation-search/cmd/server/main.go`.

## Test Notes
- Integration tests (`audit_test.go` against disposable PostgreSQL 17.12 with migrations `20261125000100`–`20261125001200`):
  - `ListResourceHistory` returns entries in `created_at DESC, id DESC` order including system rows where `actor_id IS NULL` (`"Distinct report threshold reached"`), with `actor_name == nil` and non-nil `details`.
  - `ListAuditLogs` filters accurately by `actor_id`, `entity_type`, `entity_id`, and `action`, returning `total` across paginated windows and empty `[]AuditLogEntry{}` (not `nil`) when no rows match.
  - `CanModeratorViewResourceHistory` returns `true` for a moderator scoped to the resource's course programme, `false` for an out-of-scope moderator, and `404 not_found` after `resources` row deletion (`ADM3`).
  - Confirm `audit_append_only` trigger rejects any `UPDATE`/`DELETE` attempt on `public.audit_log`.
