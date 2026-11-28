# `moderation-search/internal/service/moderation.go`

**Purpose**: Business logic for moderation workflows (MOD1–7).

## Interface

```go
type ModerationService interface {
    GetQueue(ctx context.Context, moderatorID uuid.UUID, page, perPage int) ([]*model.QueueItem, int, error)
    ReviewResource(ctx context.Context, moderatorID, resourceID uuid.UUID, decision, reason string) error
    GetCatalogueRequestQueue(ctx context.Context, actorID uuid.UUID, state string, page, perPage int) ([]*model.CatalogueRequest, int, error)
    ReviewCatalogueRequest(ctx context.Context, actorID, requestID uuid.UUID, approve bool, resolvedID *uuid.UUID, reason string) error
    GetAuditLog(ctx context.Context, actorID uuid.UUID, targetType string, targetID uuid.UUID, page, perPage int) ([]*model.AuditEntry, int, error)
}
```

## Key rules enforced
- `GetQueue` and `ReviewResource` require `HasRole(actorID, "Moderator")`.
- `ReviewResource` checks `CanModerate(moderatorID, courseID)` for the resource's course.
- No self-review: compares `moderatorID == resource.UploaderID` and returns `Forbidden`.
- `reason` required when `decision` is `"request_changes"` or `"reject"`.
- `ReviewCatalogueRequest` with `approve == false` requires a non-empty `reason`.
- 72h escalation deadline display is derived from the queue view—not computed in Go.
- Admin-level catalogue request resolution (`pending_admin` → `approved`/`declined`) requires `HasRole(actorID, "Admin")`.
