# `services/moderation-search/internal/handler/audit.go`

## Purpose
Exposes HTTP JSON endpoints for querying immutable `public.audit_log` entries and per-resource moderation/lifecycle history (`ADM4`, `MOD6`, `PER4`, `20261125000400`).

**Architectural & Contradiction Reconciliation**:
- **Canonical ownership of `/api/v1/admin/audit-logs` (`identity-catalogue` vs `moderation-search`)**:
  - In the expanded canonical blueprint, global administrator audit log querying (`GET /api/v1/admin/audit-logs`) is owned by **`services/identity-catalogue/internal/handler/admin.go`** (`AdminHandler.ListAuditLogs` -> `admin_service.go` -> `admin_repo.go`) and called by `frontend/src/lib/api/client.ts` (`api.admin.listAuditLogs`) and `frontend/src/app/admin/page.tsx`.
  - Per-resource audit history is already embedded in `GET /api/v1/moderation/resources/{id}` (`ModerationResourceDetail.AuditHistory` in `services/moderation-search/internal/repository/moderation_repo.go`).
  - Consequently, `services/moderation-search/cmd/server/main.go` instantiates only `ModerationHandler`, `SearchHandler`, and `NotificationHandler`. **Recommended resolution**: do not duplicate `/api/v1/admin/audit-logs` in `moderation-search` (update `infra/kong/kong.yml` to route `/api/v1/admin/audit-logs` to `identity-catalogue:8081`), OR retain `audit.go` strictly for standalone resource audit history (`GET /api/v1/moderation/resources/{id}/history` / alias `GET /api/v1/resources/{id}/history`). The specification below defines the exact reconciled contract if `audit.go` is compiled and mounted.
- **Fixes 4 contradictions from the earlier thin stub**:
  1. **Schema column alignment (`20261125000400_create_moderation.sql`)**: `public.audit_log` columns are `id`, `actor_id`, `entity_type`, `entity_id`, `action`, `reason`, `details`, `created_at` — NOT `target_type`/`target_id`. Query params are `actor_id`, `entity_type`, `entity_id`, and `action` (NOT `?target_type=&target_id=`). There is no separate `resource_state_history` table; resource history comes from `public.audit_log WHERE entity_type = 'resource' AND entity_id = $1`.
  2. **Canonical route prefix & envelopes**: Uses `/api/v1/...` and `httputil.ListResponse` / `httputil.WriteAppError` (`services/pkg/httputil/response.go`) instead of unprefixed paths and deprecated `pkg/response`.
  3. **Scoped moderator authorization & `ADM3` deletion edge case**: `GET /api/v1/resources/{id}/history` must enforce `actor.IsActiveStudent()`, require `moderator` or `administrator` role, and for non-admin moderators verify `app_private.can_moderate_course(actor.UserID, courseID)` (`MOD1`). If a resource was permanently deleted (`ADM3`) so its `public.resources` row no longer exists, non-admin moderators receive `404 not_found` (or `403`) rather than bypassing scope checks; administrators still inspect deleted-resource logs via `GET /api/v1/admin/audit-logs?entity_type=resource&entity_id={id}`.
  4. **Admin role isolation**: `GET /api/v1/admin/audit-logs` must strictly enforce `actor.HasRole("administrator")` (`403` for students and non-admin moderators).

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
- Mounted optionally in `services/moderation-search/internal/router/router.go` (when not superseded by `services/identity-catalogue/internal/handler/admin.go` + `services/moderation-search/internal/handler/moderation.go`):
  - `GET /api/v1/admin/audit-logs` under `Authenticate` + `RequireCompleteProfile` + `RequireRole("administrator")` (canonical owner is `identity-catalogue/internal/handler/admin.go`).
  - `GET /api/v1/moderation/resources/{id}/history` (and optional compatibility alias `GET /api/v1/resources/{id}/history`) under `Authenticate` + `RequireCompleteProfile` + `RequireAnyRole("moderator", "administrator")`.
- Backed by `services/moderation-search/internal/repository/audit.go` (or `services/moderation-search/internal/repository/moderation_repo.go`).
- Uses `actorOrUnauthorized` (package-local helper in `moderation.go`) and `middleware.Actor` (`services/pkg/middleware/auth.go`).
- Uses `httputil` (`ParseUUIDParam`, `ParseOptionalUUIDQuery`, `ParsePagination`, `WriteJSON`, `WriteAppError`, `ListResponse`, `PageMeta`) from `services/pkg/httputil/response.go`.
- DTO `AuditLogEntry` matches `repository.AuditLogEntry` in `services/identity-catalogue/internal/repository/admin_repo.go` and `AuditLogEntry` in `frontend/src/lib/api/types.ts`.

## Endpoints / Logic Owned
- **`GET /api/v1/admin/audit-logs` (`ListAuditLogs`, `ADM4`, `PER4`)** *(compatibility/delegation note: canonical in `identity-catalogue`)*:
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
  - `public.audit_log` (`id`, `actor_id`, `entity_type`, `entity_id`, `action`, `reason`, `details`, `created_at`) — read-only (`audit_append_only` trigger blocks `UPDATE`/`DELETE`/`TRUNCATE`).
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
