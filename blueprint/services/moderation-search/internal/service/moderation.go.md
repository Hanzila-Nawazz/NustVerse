# Blueprint: `services/moderation-search/internal/service/moderation.go`

## Purpose

Business-logic layer for **resource moderation** in the `moderation-search` service.
Sits between the HTTP handler (`services/moderation-search/internal/handler/moderation.go`)
and the database repository (`services/moderation-search/internal/repository/moderation.go`).

Enforces the MOD1–7 and ADM2–4 requirements:
- **Queue listing**: return the oldest-pending-first queue of resources scoped to the
  moderator's programme assignments (`moderator_scopes` → `programme_courses`), or the
  full queue for administrators. Uses the `moderation_queue` DB view.
- **Review decision**: delegate to `app_private.review_resource` via the repository.
  Accepts `published`, `changes_requested`, `rejected`, `hidden`, `archived`. Validates:
  - Actor must not be the uploader of the resource (no self-approval, MOD4).
  - `changes_requested` and `rejected` require a non-empty reason (MOD3).
  - Escalated resources (pending > 72 h) require admin or a different eligible reviewer.
- **Catalogue request queue**: list pending `catalogue_requests` assigned to the
  moderator's programmes (kind: `course`, `instructor`, `term`, `resource_type`).
- **Review catalogue request**: delegate to `app_private.review_catalogue_request`,
  passing `pending_admin` or `rejected` (moderator) or `approved` / `rejected` (admin),
  plus a required reason on rejections (ADM4). Decline always requires a reason.
- **Audit log read**: return append-only audit entries for a given entity
  (`entity_type` + `entity_id`) for admin dashboards (ADM4).
- **Hide / archive**: moderators and admins may transition published resources to
  `hidden` or `archived` via the same `review_resource` path.

The service calls DB functions via the service-role pool — no application-role RLS
applies at the connection level (see `services/pkg/db/pool.go`).

---

## Package

```go
package service
```

---

## Imports

```go
import (
    "context"
    "log/slog"

    "github.com/nustverse/moderation-search/internal/model"      // model/moderation.go
    "github.com/nustverse/moderation-search/internal/repository" // repository/moderation.go
    pkgerr "github.com/nustverse/services/pkg/errors"            // services/pkg/errors/errors.go
)
```

---

## Exports

### Service type

```go
// ModerationService owns all moderation business logic.
type ModerationService struct {
    repo   ModerationRepository
    logger *slog.Logger
}

// ModerationRepository is the data-access interface the service depends on.
// Implemented by internal/repository/moderation.go.
type ModerationRepository interface {
    // ListQueue returns the pending-review resources the actor may review,
    // oldest pending_since first, limited to `limit` rows starting from `cursor`
    // (resource UUID for keyset pagination).
    // Administrators see all pending resources; moderators see only resources
    // in courses belonging to their moderator_scopes programmes.
    ListQueue(ctx context.Context, actorID string, role string,
        cursor string, limit int) ([]*model.QueueItem, error)

    // ReviewResource calls app_private.review_resource(actor, resource, decision, reason).
    // Returns pkgerr.ErrForbidden when the caller lacks scope or violates self-approval.
    // Returns pkgerr.ErrConflict on invalid state transitions.
    ReviewResource(ctx context.Context, actorID, resourceID, decision, reason string) error

    // ListCatalogueRequests returns pending catalogue_requests for the actor's scope.
    // status filter: "pending_moderator" (moderators) or "pending_admin" (admins).
    ListCatalogueRequests(ctx context.Context, actorID, role, statusFilter string,
        cursor string, limit int) ([]*model.CatalogueRequestItem, error)

    // ReviewCatalogueRequest calls app_private.review_catalogue_request.
    ReviewCatalogueRequest(ctx context.Context, actorID, requestID, decision, reason string,
        resolvedID string) error

    // ListAuditLog returns audit_log rows for a given entity, newest first.
    ListAuditLog(ctx context.Context, entityType, entityID string,
        cursor string, limit int) ([]*model.AuditEntry, error)
}

// NewModerationService wires dependencies.
func NewModerationService(repo ModerationRepository, logger *slog.Logger) *ModerationService
```

### Methods

```go
// ListQueue returns the moderation queue visible to the actor.
// role must be "moderator" or "administrator" (extracted from JWT by handler).
// Results are keyset-paginated: cursor is the last-seen resource UUID or "".
// Page size is capped at 50 (default 20).
//
// Errors:
//   - pkgerr.ErrForbidden if role is neither moderator nor administrator
func (s *ModerationService) ListQueue(
    ctx context.Context,
    actorID, role, cursor string,
    limit int,
) ([]*model.QueueItem, error)

// ReviewResource applies a moderation decision.
// decision must be one of: published, changes_requested, rejected, hidden, archived.
// reason is required when decision is changes_requested or rejected (MOD3).
// No self-approval (MOD4): the DB function enforces actor != uploader.
//
// Errors:
//   - pkgerr.ErrValidation if decision is invalid or reason is missing
//   - pkgerr.ErrForbidden  if actor lacks scope or self-approval attempted (from DB ERRCODE 42501)
//   - pkgerr.ErrConflict   if state transition is invalid
func (s *ModerationService) ReviewResource(
    ctx context.Context,
    actorID, resourceID, decision, reason string,
) error

// ListCatalogueRequests returns catalogue requests the actor may act on.
// Moderators see pending_moderator items within their programme scopes.
// Administrators see pending_admin items (all programmes).
//
// Errors:
//   - pkgerr.ErrForbidden if role is neither moderator nor administrator
func (s *ModerationService) ListCatalogueRequests(
    ctx context.Context,
    actorID, role, cursor string,
    limit int,
) ([]*model.CatalogueRequestItem, error)

// ReviewCatalogueRequest applies a catalogue review decision.
// Moderators: decision ∈ {pending_admin, rejected}.
// Admins:     decision ∈ {approved, rejected}.
// resolvedID is the UUID of the new catalogue record on approval.
// reason is required on rejection (ADM4).
//
// Errors:
//   - pkgerr.ErrValidation if decision invalid or reason missing on rejection
//   - pkgerr.ErrForbidden  from DB ERRCODE 42501
func (s *ModerationService) ReviewCatalogueRequest(
    ctx context.Context,
    actorID, requestID, decision, reason, resolvedID string,
) error

// GetAuditLog returns audit_log entries for an entity (newest first).
// entityType: "resource", "catalogue_request", "support_request", etc.
// Only administrators may call this endpoint (enforced in handler).
//
// Errors:
//   - pkgerr.ErrForbidden if actor is not an administrator
func (s *ModerationService) GetAuditLog(
    ctx context.Context,
    actorID, entityType, entityID, cursor string,
    limit int,
) ([]*model.AuditEntry, error)
```

---

## Validation rules (service layer)

| Check | Rule | Requirement |
|---|---|---|
| `decision` (resource) | One of `published`, `changes_requested`, `rejected`, `hidden`, `archived` | MOD2–3 |
| `reason` (resource) | Required and non-empty when decision is `changes_requested` or `rejected` | MOD3 |
| `decision` (catalogue) | Moderator: `pending_admin` or `rejected`; Admin: `approved` or `rejected` | ADM4 |
| `reason` (catalogue) | Required and non-empty on `rejected` | ADM4 |
| `limit` | Clamped to [1, 50] | PER4 |

---

## Connections to other files

| File | Relationship |
|---|---|
| `services/moderation-search/internal/handler/moderation.go` | HTTP handler; calls service methods, extracts actor/role from request context |
| `services/moderation-search/internal/repository/moderation.go` | Implements `ModerationRepository`; executes `app_private.review_resource`, `app_private.review_catalogue_request`, queries `moderation_queue`, `catalogue_requests`, `audit_log` |
| `services/moderation-search/internal/model/moderation.go` | `QueueItem`, `CatalogueRequestItem`, `AuditEntry`, `ReviewResourceInput`, `ReviewCatalogueInput` |
| `services/moderation-search/cmd/main.go` | Wires `NewModerationService` with concrete repo |
| `services/moderation-search/internal/router/router.go` | Registers `/moderation/*` routes |
| `services/pkg/errors/errors.go` | Sentinel errors mapped to HTTP codes by the handler |
| `services/pkg/middleware/auth.go` | Populates actor UUID and role in request context before the handler |

---

## Endpoints / HTTP

The service layer itself owns no HTTP routes. The handler (`moderation.go`) wires:

| Method | Path | Role required | Service method |
|---|---|---|---|
| `GET` | `/moderation/queue` | moderator, administrator | `ListQueue` |
| `POST` | `/moderation/resources/:resourceId/review` | moderator, administrator | `ReviewResource` |
| `GET` | `/moderation/catalogue-requests` | moderator, administrator | `ListCatalogueRequests` |
| `POST` | `/moderation/catalogue-requests/:requestId/review` | moderator, administrator | `ReviewCatalogueRequest` |
| `GET` | `/moderation/audit` | administrator | `GetAuditLog` |

---

## DB tables / columns touched

| Table / View | Columns used | Operation |
|---|---|---|
| `moderation_queue` (view) | `resource_id`, `course_id`, `pending_since`, `escalation_at` | SELECT (via repo `ListQueue`) |
| `resources` | `id`, `status`, `uploader_id`, `offering_id`, `pending_since` | UPDATE via `app_private.review_resource` |
| `audit_log` | `id`, `actor_id`, `entity_type`, `entity_id`, `action`, `reason`, `details`, `created_at` | INSERT (by DB fn), SELECT |
| `catalogue_requests` | `id`, `requester_id`, `programme_id`, `kind`, `proposed_name`, `proposed_code`, `status`, `resolved_course_id`, `resolved_instructor_id`, `resolved_term_id`, `resolved_resource_type_id`, `reviewed_by`, `reviewed_at`, `review_reason`, `resource_id`, `created_at` | SELECT, UPDATE via `app_private.review_catalogue_request` |
| `moderator_scopes` | `user_id`, `programme_id` | SELECT (scope filter in repo) |
| `programme_courses` | `programme_id`, `course_id` | SELECT (scope join in repo) |
| `course_offerings` | `id`, `course_id` | SELECT (join to resolve course from resource) |

All via service-role pool; RLS bypassed at connection level.

---

## Error handling

| Scenario | Service error | HTTP code (handler maps) |
|---|---|---|
| Invalid decision value | `pkgerr.ErrValidation` | 422 Unprocessable Entity |
| Missing reason on rejection / changes requested | `pkgerr.ErrValidation` | 422 |
| Self-approval attempted (DB ERRCODE 42501) | `pkgerr.ErrForbidden` | 403 Forbidden |
| Moderator lacks programme scope (DB 42501) | `pkgerr.ErrForbidden` | 403 |
| Invalid state transition (DB exception) | `pkgerr.ErrConflict` | 409 Conflict |
| Resource not found | `pkgerr.ErrNotFound` | 404 Not Found |
| DB unreachable | wrapped error | 500 Internal Server Error |

> [!NOTE]
> The DB functions (`app_private.review_resource`, `app_private.review_catalogue_request`)
> enforce self-approval, scope, and state-machine rules at the database level (ERRCODE 42501
> for auth failures). The repository maps these to `pkgerr.ErrForbidden`; the service
> forwards them unchanged to the handler.

---

## Config / env vars

The service reads no env vars directly. Dependencies are injected via the constructor.
The underlying pool uses `DATABASE_URL`; auth middleware uses `JWT_SECRET`
(both from `services/pkg/config/config.go` read by `cmd/main.go`).

---

## Test notes

- **Unit — `ReviewResource` happy path**: mock repo returning nil; assert no error.
- **Unit — missing reason**: call `ReviewResource` with `decision="changes_requested"` and
  empty reason; assert `pkgerr.ErrValidation` before repo is called.
- **Unit — invalid decision**: call with `decision="retracted"`; assert `ErrValidation`.
- **Unit — self-approval**: mock repo returning `pkgerr.ErrForbidden`; assert 403.
- **Unit — `ListQueue` moderator filter**: mock repo returning 2 items; assert count.
- **Unit — `ReviewCatalogueRequest` missing reason on rejection**: assert `ErrValidation`.
- **Integration**: run against local PostgreSQL; insert a `pending_review` resource;
  call `ReviewResource` as a moderator with correct scope → `published`;
  verify `audit_log` entry exists with `action='published'`.
- Coverage target ≥ 60% (MNT2).
