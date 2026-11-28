# `services/moderation-search/internal/handler/audit.go`

## Purpose
Exposes HTTP JSON endpoints for querying immutable `public.audit_log` entries and per-resource moderation/lifecycle history (`ADM4`, `MOD6`, `PER4`, `20261125000400`).


## Imports
- `context`
- `net/http`
- `time`
- `encoding/json`
- `github.com/google/uuid`
- `github.com/nustverse/nustverse/services/pkg/db`
- `github.com/nustverse/nustverse/services/pkg/httputil`
- `github.com/nustverse/nustverse/services/pkg/middleware`

## Exported Structs, Interfaces & Functions
```go
package handler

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

type ResourceHistoryResponse struct {
	ResourceID uuid.UUID       `json:"resource_id"`
	Items      []AuditLogEntry `json:"items"`
}

type AuditServicer interface {
	ListAuditLogs(ctx context.Context, actor middleware.Actor, filter AuditLogFilter) ([]AuditLogEntry, int64, error)
	ListResourceHistory(ctx context.Context, actor middleware.Actor, resourceID uuid.UUID) ([]AuditLogEntry, error)
}

type AuditHandler struct {
	svc AuditServicer
}

func NewAuditHandler(svc AuditServicer) *AuditHandler
func (h *AuditHandler) ListAuditLogs(w http.ResponseWriter, r *http.Request)
func (h *AuditHandler) GetResourceHistory(w http.ResponseWriter, r *http.Request)
```

Internal helpers:
```go
// Reuses package-local actorOrUnauthorized and optionalTrimmedQuery from moderation.go / search.go.
```

## Connections to Other Files
- Optional adapter for resource history in `services/moderation-search/internal/router/router.go`:
  - Do not register the global administrator audit route here. Identity-catalogue exclusively owns it. ListAuditLogs is an unmounted adapter with the equivalent response contract below.
  - `GET /api/v1/moderation/resources/{id}/history`  under `Authenticate` + `RequireCompleteProfile` + `RequireAnyRole("moderator", "administrator")`.
- Backed by `services/moderation-search/internal/repository/audit.go` (or `services/moderation-search/internal/repository/moderation_repo.go`).
- Uses `actorOrUnauthorized` (package-local helper in `moderation.go`) and `middleware.Actor` (`services/pkg/middleware/auth.go`).
- Uses `httputil` (`ParseUUIDParam`, `ParseOptionalUUIDQuery`, `ParsePagination`, `WriteJSON`, `WriteAppError`, `ListResponse`, `PageMeta`) from `services/pkg/httputil/response.go`.
- DTO `AuditLogEntry` matches `repository.AuditLogEntry` in `services/identity-catalogue/internal/repository/admin_repo.go` and `AuditLogEntry` in `frontend/src/lib/api/types.ts`.

## Endpoints / Logic Owned
- **Unmounted `ListAuditLogs` adapter (`ADM4`, `PER4`)**:
  - Extracts `Actor` via `actorOrUnauthorized` (`401` if missing).
  - Enforces `actor.IsActiveStudent() && actor.HasRole("administrator")` in service layer (`403` otherwise).
  - Parses optional query parameters:
    - `actor_id`: `httputil.ParseOptionalUUIDQuery(r, "actor_id")` (`400` on invalid UUID)
    - `entity_type`: trimmed optional string (e.g. `"resource"`, `"catalogue_request"`, `"support_request"`, `"profile"`, `"course"`)
    - `entity_id`: `httputil.ParseOptionalUUIDQuery(r, "entity_id")` (`400` on invalid UUID)
    - `action`: trimmed optional string (e.g. `"published"`, `"changes_requested"`, `"rejected"`, `"hidden"`, `"archived"`, `"permanently_deleted"`)
    - Pagination: `httputil.ParsePagination(r, 20, 100)` (`400` on invalid `page` or `per_page`)
  - Returns `200 OK` with `httputil.ListResponse[AuditLogEntry]`:
    ```json
    {
      "items": [
        {
          "id": "uuid",
          "actor_id": "uuid",
          "actor_name": "Mod Name",
          "entity_type": "resource",
          "entity_id": "uuid",
          "action": "changes_requested",
          "reason": "Missing cover page",
          "details": { "previous_status": "pending_review" },
          "created_at": "2026-11-28T05:00:00Z"
        }
      ],
      "pagination": { "page": 1, "per_page": 20, "total": 1, "has_more": false }
    }
    ```
- **`GET /api/v1/moderation/resources/{id}/history` (`GetResourceHistory`, `MOD1`, `MOD6`)**:
  - Extracts `Actor` via `actorOrUnauthorized` (`401` if missing).
  - Parses `{id}` path param via `httputil.ParseUUIDParam(r, "id")` (`400` on non-UUID).
  - Calls `h.svc.ListResourceHistory(r.Context(), actor, resourceID)`:
    - Verifies `actor.IsActiveStudent() && (actor.HasRole("moderator") || actor.HasRole("administrator"))` (`403` otherwise).
    - If `!actor.HasRole("administrator")`: looks up resource course and verifies `app_private.can_moderate_course(actor.UserID, courseID)` (`404` if resource missing/deleted, `403` if outside moderator scope).
    - Queries `public.audit_log` (`entity_type = 'resource' AND entity_id = $1`, ordered `created_at DESC, id DESC`).
  - Normalizes `nil` slice to `[]AuditLogEntry{}` and writes `200 OK` with `ResourceHistoryResponse`.

## Data / DB Tables & Functions Touched
- None directly in handler; underlying service/repository reads:
  - `public.audit_log` (`id`, `actor_id`, `entity_type`, `entity_id`, `action`, `reason`, `details`, `created_at`) ; read-only (`audit_append_only` trigger blocks `UPDATE`/`DELETE`/`TRUNCATE`).
  - `public.profiles` (`id`, `display_name`) for `actor_name` join (`LEFT JOIN` so system actions with `actor_id IS NULL` such as 3-report auto-hide still render).
  - `public.resources` (`id`, `offering_id`) + `public.course_offerings` (`id`, `course_id`) + `app_private.can_moderate_course(uuid, uuid)` for moderator scope enforcement.

## Error Handling
- Missing `Actor` returns `401 unauthorized`.
- Invalid UUID query/path params (`{id}`, `actor_id`, `entity_id`) or malformed `page`/`per_page` return `400 validation_error` via `httputil.WriteAppError`.
- Students on `/history` or non-admins on `/admin/audit-logs`, and out-of-scope moderators on `/history`, return `403 forbidden`.
- Missing or permanently deleted resource on non-admin `/history` returns `404 not_found`.
- SQL/pool failures return sanitized `500`/`503` JSON envelopes without leaking SQL state (`SEC6`).

## Config / Env
- None directly.

## Test Notes
- Handler unit tests (`audit_test.go`) with mock `AuditServicer` and `httptest`:
  - `ListAuditLogs` returns `400` on `?entity_id=not-a-uuid` or `?actor_id=bad`, forwards `entity_type`, `entity_id`, `action`, `limit`, `offset`, serializes empty items as `[]`, and propagates `403` for non-admin actors.
  - `GetResourceHistory` returns `401` without actor, `400` on non-UUID `{id}`, `200 OK` with `{"resource_id": ..., "items": []}` when empty, and propagates `403` for students or out-of-scope moderators.
