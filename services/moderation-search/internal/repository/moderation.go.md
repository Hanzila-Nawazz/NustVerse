# `moderation-search/internal/repository/moderation.go`

**Purpose**: Data access for the moderation queue: pending resources, scoped moderator access, and review submission.

## Interface

```go
type ModerationRepository interface {
    // Queue
    ListPendingQueue(ctx context.Context, moderatorID uuid.UUID, page, perPage int) ([]*model.QueueItem, int, error)
    GetQueueItem(ctx context.Context, moderatorID, resourceID uuid.UUID) (*model.QueueItem, error)

    // Review (calls DB function)
    ReviewResource(ctx context.Context, actorID, resourceID uuid.UUID, decision, reason string) error

    // Catalogue request queue
    ListCatalogueRequests(ctx context.Context, moderatorID uuid.UUID, state string, page, perPage int) ([]*model.CatalogueRequest, int, error)
    ReviewCatalogueRequest(ctx context.Context, actorID, requestID uuid.UUID, approve bool, resolvedID *uuid.UUID, reason string) error

    // Moderator scope check
    CanModerate(ctx context.Context, moderatorID, courseID uuid.UUID) (bool, error)
}
```

## SQL calls
| Method | SQL |
|---|---|
| `ReviewResource` | `SELECT app_private.review_resource($1, $2, $3, $4)` |
| `ReviewCatalogueRequest` | `SELECT app_private.review_catalogue_request($1, $2, $3, $4, $5)` |
| `CanModerate` | `SELECT app_private.can_moderate_course($1, $2)` |
| `ListPendingQueue` | `SELECT` from `public.moderation_queue` view, filtered by moderator scope, ordered by `escalate_at ASC` (oldest first, MOD2) |

## Notes
- Returns `Forbidden` if moderator attempts to review their own upload (MOD5 / no self-approval).
- Reason is required for `request_changes` and `reject` decisions (MOD3); validated in service layer.
