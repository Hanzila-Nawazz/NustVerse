# `services/moderation-search/internal/handler/moderation.go`

## Purpose
Exposes HTTP JSON handlers for scoped pending-resource moderation queues, quarantine-safe resource inspection, moderation decisions (approve/publish, request changes, reject, hide, archive), administrator escalated-queue (`>72h`) and hidden-resource queues, and permanent administrator resource deletion (`MOD1-7`, `CHK7`, `ADM3`, `ADM4`, `PER4`, `20261125000400`, `20261125000500`). Extracts the authenticated `middleware.Actor`, validates query/path/JSON parameters via `httputil`, delegates business authorization and storage cleanup to `service.ModerationService`, and provides package-local actor/query helpers shared across `services/moderation-search/internal/handler/`.

**Architectural & Contradiction Reconciliation**:
- **Fixes 5 contradictions from the earlier thin stub**:
  1. **Canonical `/api/v1` paths & Chi `{id}` parameters**: Replaces `/moderation/queue/:resourceID` and `/moderation/queue/:resourceID/review` with `/api/v1/moderation/queue`, `/api/v1/moderation/resources/{id}`, and `/api/v1/moderation/resources/{id}/review`, and adds administrator routes `GET /api/v1/admin/moderation/escalated` (`MOD7`), `GET /api/v1/admin/resources/hidden` (`ADM3`, `MOD5`), and `DELETE /api/v1/admin/resources/{id}` (`ADM3`), matching `services/moderation-search/internal/router/router.go` and `frontend/src/lib/api/client.ts`.
  2. **Reconciles catalogue-request ownership (`services/identity-catalogue/internal/handler/catalogue.go`)**: Removes `/moderation/catalogue-requests*` from `ModerationHandler`. Two-stage catalogue request queue and review (`GET /api/v1/catalogue/requests/queue`, `POST /api/v1/catalogue/requests/{id}/review`) belong strictly to `CatalogueHandler` in `identity-catalogue` (`services/moderation-search/internal/router/router.go.md`, `services/moderation-search/cmd/server/main.go.md`).
  3. **Canonical decision enum & `204 No Content` responses (`20261125000400`, `moderation_service.go`, `client.ts`)**: `ReviewResource` accepts `service.ReviewResourceInput` (`decision` in `"published" | "changes_requested" | "rejected" | "hidden" | "archived"`, optional `reason` required for `changes_requested`/`rejected`) and returns `204 No Content`.
  4. **Quarantine-safe detail invariant (`CHK7`)**: `GetDetail` returns `repository.ModerationResourceDetail` containing safe file metadata, `sha256`, `extracted_preview` (max 2,000 chars), `duplicate_flags`, `reports`, and `audit_history` — never exposing `object_key`, `storage_container`, or presigned quarantine URLs.
  5. **Deletes with required audit reason (`ADM3`, `ADM4`, `client.ts`)**: `PermanentlyDeleteResource` extracts `reason` from either a JSON `ReasonRequest` body or `?reason=` query fallback (supporting HTTP proxies that strip `DELETE` bodies) before calling `svc.PermanentlyDeleteResource`.

## Imports
- `context`
- `errors`
- `io`
- `net/http`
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

type ModerationServicer interface {
	ListQueue(ctx context.Context, actor middleware.Actor, filter repository.ModerationQueueFilter) ([]repository.ModerationQueueItem, int64, error)
	ListEscalatedQueue(ctx context.Context, actor middleware.Actor, limit, offset int) ([]repository.ModerationQueueItem, int64, error)
	GetModerationDetail(ctx context.Context, actor middleware.Actor, resourceID uuid.UUID) (repository.ModerationResourceDetail, error)
	ReviewResource(ctx context.Context, actor middleware.Actor, resourceID uuid.UUID, in service.ReviewResourceInput) error
	ListHiddenResources(ctx context.Context, actor middleware.Actor, limit, offset int) ([]repository.HiddenResourceSummary, int64, error)
	PermanentlyDeleteResource(ctx context.Context, actor middleware.Actor, resourceID uuid.UUID, reason string) error
}

type ReasonRequest struct {
	Reason string `json:"reason"`
}

type ModerationHandler struct {
	svc ModerationServicer
}

func NewModerationHandler(svc ModerationServicer) *ModerationHandler
func (h *ModerationHandler) ListQueue(w http.ResponseWriter, r *http.Request)
func (h *ModerationHandler) ListEscalatedQueue(w http.ResponseWriter, r *http.Request)
func (h *ModerationHandler) GetDetail(w http.ResponseWriter, r *http.Request)
func (h *ModerationHandler) ReviewResource(w http.ResponseWriter, r *http.Request)
func (h *ModerationHandler) ListHiddenResources(w http.ResponseWriter, r *http.Request)
func (h *ModerationHandler) PermanentlyDeleteResource(w http.ResponseWriter, r *http.Request)
```

Package-local helpers (shared across `package handler` in `services/moderation-search/internal/handler/{moderation,search,notification,audit}.go`):
```go
func actorOrUnauthorized(w http.ResponseWriter, r *http.Request) (middleware.Actor, bool)
func parseOptionalTrimmedQuery(r *http.Request, name string) *string
func parseReasonFromDelete(w http.ResponseWriter, r *http.Request) (string, error)
```

## Connections to Other Files
- Mounted in `services/moderation-search/internal/router/router.go` under `Authenticate` + `RequireCompleteProfile` + `DefaultIPPolicy` and `RequireAnyRole("moderator", "administrator")` / `RequireRole("administrator")`.
- Constructed in `services/moderation-search/cmd/server/main.go`, receiving `*service.ModerationService` (`services/moderation-search/internal/service/moderation_service.go`).
- Returns DTOs from `services/moderation-search/internal/repository/moderation_repo.go`.
- Exports package-local `actorOrUnauthorized` and `parseOptionalTrimmedQuery` consumed by `services/moderation-search/internal/handler/search.go`, `notification.go`, and `audit.go`.
- Uses `httputil` (`DecodeJSON`, `ParseUUIDParam`, `ParseOptionalUUIDQuery`, `ParsePagination`, `WriteJSON`, `WriteNoContent`, `WriteError`, `WriteAppError`, `ListResponse`, `PageMeta`) from `services/pkg/httputil/response.go`.
- Consumed by `frontend/src/lib/api/client.ts` (`api.moderation.*`, `api.admin.{listEscalatedQueue,listHiddenResources,permanentlyDeleteResource}`), `frontend/src/app/moderator/page.tsx`, `frontend/src/app/admin/page.tsx`, `frontend/src/components/moderation/{ModerationQueue,ReviewPanel}.tsx`.
- Routed upstream by Kong (`infra/kong/kong.yml` -> `http://moderation-search:8083`).

## Endpoints / Logic Owned

| Method | Path | Role Guard | Handler Method | Success Status |
|---|---|---|---|---|
| `GET` | `/api/v1/moderation/queue` | `moderator \| administrator` | `ListQueue` | `200 OK` |
| `GET` | `/api/v1/moderation/resources/{id}` | `moderator \| administrator` | `GetDetail` | `200 OK` |
| `POST` | `/api/v1/moderation/resources/{id}/review` | `moderator \| administrator` | `ReviewResource` | `204 No Content` |
| `GET` | `/api/v1/admin/moderation/escalated` | `administrator` | `ListEscalatedQueue` | `200 OK` |
| `GET` | `/api/v1/admin/resources/hidden` | `administrator` | `ListHiddenResources` | `200 OK` |
| `DELETE` | `/api/v1/admin/resources/{id}` | `administrator` | `PermanentlyDeleteResource` | `204 No Content` |

- **`ListQueue` (`GET /api/v1/moderation/queue`, `MOD1`, `MOD2`, `MOD7`, `PER4`)**:
  - Extracts `actor`, parses optional `course_id` and `school_id` via `httputil.ParseOptionalUUIDQuery`, and parses pagination via `httputil.ParsePagination(r, 20, 100)`.
  - Calls `h.svc.ListQueue(r.Context(), actor, filter)`, normalizes `nil` slice to `[]repository.ModerationQueueItem{}`, computes `HasMore: int64(offset)+int64(len(items)) < total`, and writes `200 OK` with `httputil.ListResponse[repository.ModerationQueueItem]`.
- **`ListEscalatedQueue` (`GET /api/v1/admin/moderation/escalated`, `MOD7`, `PER4`)**:
  - Extracts `actor`, parses `httputil.ParsePagination(r, 20, 100)`, calls `h.svc.ListEscalatedQueue`, and writes `200 OK` with `httputil.ListResponse[repository.ModerationQueueItem]` (containing items past `moderation_escalation_hours = 72`).
- **`GetDetail` (`GET /api/v1/moderation/resources/{id}`, `CHK7`, `MOD3`, `MOD6`)**:
  - Extracts `actor`, parses `{id}` via `httputil.ParseUUIDParam(r, "id")`, calls `h.svc.GetModerationDetail(r.Context(), actor, resourceID)`, normalizes nil slices (`Tags`, `Files`, `DuplicateFlags`, `Reports`, `AuditHistory`) to empty JSON arrays, and writes `200 OK` with `repository.ModerationResourceDetail`.
- **`ReviewResource` (`POST /api/v1/moderation/resources/{id}/review`, `MOD3-7`)**:
  - Extracts `actor`, parses `{id}`, and decodes `service.ReviewResourceInput` (`decision`, optional `reason`) via `httputil.DecodeJSON(w, r, &in, 16<<10)`.
  - Calls `h.svc.ReviewResource(r.Context(), actor, resourceID, in)` and writes `204 No Content` via `httputil.WriteNoContent(w)`.
- **`ListHiddenResources` (`GET /api/v1/admin/resources/hidden`, `ADM3`, `MOD5`, `PER4`)**:
  - Extracts `actor`, parses `httputil.ParsePagination(r, 20, 100)`, calls `h.svc.ListHiddenResources`, normalizes nil slice to `[]repository.HiddenResourceSummary{}`, and writes `200 OK` with `httputil.ListResponse[repository.HiddenResourceSummary]`.
- **`PermanentlyDeleteResource` (`DELETE /api/v1/admin/resources/{id}`, `ADM3`, `MOD6`)**:
  - Extracts `actor`, parses `{id}`, extracts `reason` via `parseReasonFromDelete` (reads JSON `ReasonRequest` when body is non-empty, else `?reason=`), calls `h.svc.PermanentlyDeleteResource(r.Context(), actor, resourceID, reason)`, and writes `204 No Content`.

## DB Tables & Columns Touched
None directly in handler; delegates through `ModerationService` -> `ModerationRepo` (`services/moderation-search/internal/repository/moderation_repo.go`) to:
- `public.moderation_queue` view (`resource_id`, `course_id`, `pending_since`, `escalation_at`)
- `public.resources` (`id`, `uploader_id`, `offering_id`, `resource_type_id`, `title`, `description`, `status`, `current_revision_id`, `pending_since`, `published_at`, `updated_at`)
- `public.resource_revisions`, `public.resource_files` (`id`, `slot`, `original_name`, `byte_size`, `storage_state`, `detected_format`, `sha256`, `antivirus_result`, `check_status`, `extracted_text`, `extracted_pages`, `duplicate_of_file_id`)
- `public.moderator_scopes` (`user_id`, `programme_id`, `admission_year`), `public.programme_courses` (`programme_id`, `course_id`), `public.platform_settings` (`moderation_escalation_hours`)
- `public.resource_duplicate_flags`, `public.resource_reports`, `public.audit_log` (`id`, `actor_id`, `entity_type`, `entity_id`, `action`, `reason`, `details`, `created_at`)
- `public.event_outbox` and `public.resource_search_documents` (via `resources_outbox` and `resources_search` triggers)
- SQL functions `app_private.can_moderate_course(uuid, uuid)` and `app_private.review_resource(uuid, uuid, text, text)`.

## Error Handling
- Missing `Actor` returns `401 unauthorized` via `actorOrUnauthorized`.
- Invalid UUIDs (`{id}`, `?course_id=`, `?school_id=`), bad pagination, malformed/oversized JSON, or unknown JSON fields return `400`/`413`/`415` via `httputil.WriteAppError`.
- Service/DB domain failures propagate via `httputil.WriteAppError`:
  - `403 forbidden`: missing `moderator`/`administrator` role, out-of-scope course, self-approval (`MOD4`), non-admin reviewing `>72h` escalated item (`MOD7`), or non-admin restoring hidden resource.
  - `404 not_found`: resource does not exist.
  - `409 conflict` / `422 validation_error`: invalid decision/state transition or missing `reason` for `changes_requested`, `rejected`, or permanent deletion (`MOD3`, `ADM3`).
  - `500`/`503`: masked safely (`SEC6`).

## Config / Env Vars
- None directly (`storage.Client` used for permanent deletion cleanup is injected into `ModerationService` by `services/moderation-search/cmd/server/main.go`).

## Test Notes
- Handler unit tests (`moderation_test.go` using `net/http/httptest` and mock `ModerationServicer`):
  - All 6 endpoints return `401` when `Actor` is missing and `400 validation_error` on malformed `{id}`/`?course_id=`/`?school_id=` UUIDs.
  - `ListQueue` serializes empty results as `{"items": [], "pagination": {...}}` (never `null`).
  - `ReviewResource` returns `204 No Content` on success, rejects unknown JSON fields (`400`), and propagates `403` (self-approval / escalated) and `422` (missing reason).
  - `PermanentlyDeleteResource` accepts `reason` in either JSON `DELETE` body or `?reason=` query param, returns `204 No Content`, and propagates `422` on blank reason.
