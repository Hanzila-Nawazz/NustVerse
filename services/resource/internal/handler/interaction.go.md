# `services/resource/internal/handler/interaction.go`

## Purpose
Exposes HTTP JSON handlers for student interactions on published academic resources (`RES4`, `RES5`, `RES6`, `MOD5`, `PER4`, `SEC6`, `20261125000500`): idempotent resource bookmarking and paginated bookmark listing, reversible helpful voting, and duplicate-safe resource reporting (which triggers automatic hiding and search-index removal once the distinct report threshold is reached). Extracts the authenticated `middleware.Actor`, validates Chi UUID path parameters, pagination, and JSON payloads via `httputil`, and delegates persistence and domain checks to `service.ResourceService`.

**Architectural & Contradiction Reconciliation**:
- **Fixes 5 contradictions from the earlier thin stub**:
  1. **Canonical `/api/v1` paths & Chi `{id}` syntax (`router.go.md`, `client.ts.md`)**:
     - Replaces `/resources/:id/bookmark`, `/resources/bookmarks`, `/resources/:id/helpful`, and `/resources/:id/report` with `/api/v1/resources/{id}/bookmark`, `/api/v1/me/bookmarks` (avoiding path ambiguity with `/resources/{id}`), `/api/v1/resources/{id}/helpful`, and plural `/api/v1/resources/{id}/reports`.
  2. **Idempotent `PUT` semantics & exact response shapes (`router.go.md`, `resource_service.go.md`, `client.ts.md`)**:
     - Uses `PUT` (not `POST`) for `/bookmark` (`AddBookmark` -> `200 OK` `{ "resource_id", "bookmarked": true }`) and `/helpful` (`AddHelpfulVote` -> `200 OK` `HelpfulVoteResult{ resource_id, helpful_count, has_voted_helpful: true }`).
     - `RemoveHelpfulVote` (`DELETE /api/v1/resources/{id}/helpful`) returns `200 OK` with updated `HelpfulVoteResult{ resource_id, helpful_count, has_voted_helpful: false }` (not `204`), so the UI can reconcile the live vote counter immediately.
     - `CreateReport` (`POST /api/v1/resources/{id}/reports`) returns `201 Created` with `repository.ReportResult{ resource_id, reported: true, auto_hidden }`.
  3. **Canonical report payload (`service.CreateReportInput`)**: Expects `{ "category": "...", "details": "..." }` (`category` in `"wrong_course" | "duplicate" | "broken_file_or_link" | "copyright" | "inappropriate" | "other"`, with required `details` `<= 500` chars when `category == "other"`), replacing the stub's `reason`/`detail` field mismatch.
  4. **Duplicate vote vs duplicate report handling (`interaction_repo.go.md`, `20261125000500`)**: `AddBookmark` and `AddHelpfulVote` are idempotent (`ON CONFLICT DO NOTHING`, returning `200 OK`), whereas `CreateReport` enforces strict uniqueness per `(user_id, resource_id)` and returns `409 conflict` on repeat report attempts.
  5. **Standardized helpers & envelopes**: Uses `actorOrUnauthorized` (package-local in `services/resource/internal/handler/resource.go`), `httputil.ParseUUIDParam`, `httputil.ParsePagination`, `httputil.DecodeJSON`, `httputil.WriteJSON`, `httputil.WriteNoContent`, `httputil.WriteAppError`, and `httputil.ListResponse[repository.BookmarkItem]` (`[]BookmarkItem{}` when empty, never `null`).

## Imports
- `context`
- `net/http`
- `github.com/google/uuid`
- `github.com/nustverse/nustverse/services/pkg/httputil`
- `github.com/nustverse/nustverse/services/pkg/middleware`
- `github.com/nustverse/nustverse/services/resource/internal/repository`
- `github.com/nustverse/nustverse/services/resource/internal/service`

## Exports
```go
package handler

type InteractionServicer interface {
	AddBookmark(ctx context.Context, actor middleware.Actor, resourceID uuid.UUID) (bool, error)
	RemoveBookmark(ctx context.Context, actor middleware.Actor, resourceID uuid.UUID) error
	ListMyBookmarks(ctx context.Context, actor middleware.Actor, limit, offset int) ([]repository.BookmarkItem, int64, error)
	AddHelpfulVote(ctx context.Context, actor middleware.Actor, resourceID uuid.UUID) (repository.HelpfulVoteResult, error)
	RemoveHelpfulVote(ctx context.Context, actor middleware.Actor, resourceID uuid.UUID) (repository.HelpfulVoteResult, error)
	CreateReport(ctx context.Context, actor middleware.Actor, resourceID uuid.UUID, input service.CreateReportInput) (repository.ReportResult, error)
}

type BookmarkStatusResponse struct {
	ResourceID uuid.UUID `json:"resource_id"`
	Bookmarked bool      `json:"bookmarked"`
}

type InteractionHandler struct {
	svc InteractionServicer
}

func NewInteractionHandler(svc InteractionServicer) *InteractionHandler
func (h *InteractionHandler) AddBookmark(w http.ResponseWriter, r *http.Request)
func (h *InteractionHandler) RemoveBookmark(w http.ResponseWriter, r *http.Request)
func (h *InteractionHandler) ListMyBookmarks(w http.ResponseWriter, r *http.Request)
func (h *InteractionHandler) AddHelpfulVote(w http.ResponseWriter, r *http.Request)
func (h *InteractionHandler) RemoveHelpfulVote(w http.ResponseWriter, r *http.Request)
func (h *InteractionHandler) CreateReport(w http.ResponseWriter, r *http.Request)
```

Reuses package-local helper from `services/resource/internal/handler/resource.go`:
```go
func actorOrUnauthorized(w http.ResponseWriter, r *http.Request) (middleware.Actor, bool)
```

## Connections to Other Files
- Mounted in `services/resource/internal/router/router.go` under `Authenticate` + `RequireCompleteProfile` + `DefaultIPPolicy`.
- Constructed in `services/resource/cmd/server/main.go`, receiving `*service.ResourceService` (`services/resource/internal/service/resource_service.go`, which implements `InteractionServicer`).
- Indirectly backed by `services/resource/internal/repository/interaction_repo.go` (`InteractionRepo`).
- Shares package-local `actorOrUnauthorized` with `services/resource/internal/handler/resource.go` and `upload.go`.
- Uses `httputil` helpers (`DecodeJSON`, `ParseUUIDParam`, `ParsePagination`, `WriteJSON`, `WriteNoContent`, `WriteAppError`, `ListResponse`, `PageMeta`) from `services/pkg/httputil/response.go`.
- Consumed by `frontend/src/lib/api/client.ts` (`api.resources.{addBookmark, removeBookmark, listMyBookmarks, addHelpfulVote, removeHelpfulVote, createReport}`), `frontend/src/app/resources/[id]/page.tsx`, and `frontend/src/app/dashboard/page.tsx`.
- Routed upstream by Kong (`infra/kong/kong.yml` -> `http://resource:8082`).

## Endpoints / Logic Owned

| Method | Path | Handler Method | Success Status | Response Body |
|---|---|---|---|---|
| `GET` | `/api/v1/me/bookmarks` | `ListMyBookmarks` | `200 OK` | `httputil.ListResponse[repository.BookmarkItem]` |
| `PUT` | `/api/v1/resources/{id}/bookmark` | `AddBookmark` | `200 OK` | `BookmarkStatusResponse` |
| `DELETE` | `/api/v1/resources/{id}/bookmark` | `RemoveBookmark` | `204 No Content` | Empty body |
| `PUT` | `/api/v1/resources/{id}/helpful` | `AddHelpfulVote` | `200 OK` | `repository.HelpfulVoteResult` |
| `DELETE` | `/api/v1/resources/{id}/helpful` | `RemoveHelpfulVote` | `200 OK` | `repository.HelpfulVoteResult` |
| `POST` | `/api/v1/resources/{id}/reports` | `CreateReport` | `201 Created` | `repository.ReportResult` |

- **`ListMyBookmarks` (`GET /api/v1/me/bookmarks`, `RES4`, `PER4`)**:
  - Extracts `actor` via `actorOrUnauthorized`.
  - Parses pagination via `httputil.ParsePagination(r, 20, 100)`.
  - Calls `h.svc.ListMyBookmarks(r.Context(), actor, perPage, offset)`.
  - Normalizes `nil` slice to `[]repository.BookmarkItem{}`, computes `HasMore: int64(offset)+int64(len(items)) < total`, and writes `200 OK` with `httputil.ListResponse[repository.BookmarkItem]`.
- **`AddBookmark` (`PUT /api/v1/resources/{id}/bookmark`, `RES4`)**:
  - Extracts `actor`, parses `{id}` via `httputil.ParseUUIDParam(r, "id")`, calls `h.svc.AddBookmark(r.Context(), actor, resourceID)`, and writes `200 OK` with `BookmarkStatusResponse{ResourceID: resourceID, Bookmarked: true}`.
- **`RemoveBookmark` (`DELETE /api/v1/resources/{id}/bookmark`, `RES4`)**:
  - Extracts `actor`, parses `{id}`, calls `h.svc.RemoveBookmark(r.Context(), actor, resourceID)`, and writes `204 No Content` via `httputil.WriteNoContent(w)`.
- **`AddHelpfulVote` & `RemoveHelpfulVote` (`PUT`/`DELETE /api/v1/resources/{id}/helpful`, `RES5`)**:
  - Extract `actor` and `{id}`, call `h.svc.AddHelpfulVote` / `h.svc.RemoveHelpfulVote`, and write `200 OK` with `repository.HelpfulVoteResult` (`{"resource_id": ..., "helpful_count": 12, "has_voted_helpful": true|false}`).
- **`CreateReport` (`POST /api/v1/resources/{id}/reports`, `RES6`, `MOD5`)**:
  - Extracts `actor` and `{id}`.
  - Decodes `service.CreateReportInput` (`category`, optional `details`) via `httputil.DecodeJSON(w, r, &input, 16<<10)`.
  - Calls `h.svc.CreateReport(r.Context(), actor, resourceID, input)` and writes `201 Created` with `repository.ReportResult` (`{"resource_id": ..., "reported": true, "auto_hidden": false|true}`).

## DB Tables & Columns Touched
None directly in handler; delegates through `ResourceService` -> `InteractionRepo` to:
- `public.bookmarks` (`user_id`, `resource_id`, `created_at`) — `BEFORE INSERT` trigger `bookmarks_visible` (`app_private.require_visible_interaction()`)
- `public.helpful_votes` (`user_id`, `resource_id`, `created_at`) — `BEFORE INSERT` trigger `helpful_votes_visible`
- `public.resource_reports` (`user_id`, `resource_id`, `reason`, `created_at`) — `BEFORE INSERT` trigger `resource_reports_visible` and `AFTER INSERT` trigger `resource_reports_auto_hide` (`app_private.hide_after_reports()`)
- `public.platform_settings` (`report_hide_threshold`, default `3`)
- `public.resources` (`id`, `status`, `title`, `offering_id`, `resource_type_id`, `current_revision_id`, `published_at` — auto-transitioned to `'hidden'` on threshold)
- `public.audit_log` (`entity_type`, `entity_id`, `action`, `reason` — `'hidden'` system audit entry on 3rd distinct report)
- `public.event_outbox` & `public.resource_search_documents` (updated atomically via `resources_outbox` and `resources_search` triggers when auto-hidden)
- Read joins in `ListMyBookmarks`: `public.course_offerings`, `public.courses`, `public.resource_types`, `public.resource_revisions`.

## Error Handling
- Missing `Actor` returns `401 unauthorized` (`actorOrUnauthorized`).
- Invalid `{id}` path UUID or malformed `?page=`/`?per_page=` returns `400 validation_error` via `httputil.WriteAppError`.
- Invalid JSON, unknown fields, missing `application/json` `Content-Type`, or body `> 16 KiB` on `CreateReport` returns `400`/`415`/`413` via `httputil.DecodeJSON`.
- Service/DB domain failures propagate via `httputil.WriteAppError`:
  - `403 forbidden`: unverified, incomplete, or suspended profile (`app_private.is_active_student`).
  - `404 not_found`: resource does not exist or is not `'published'` (`"Resource is unavailable"`).
  - `409 conflict`: duplicate report by same `user_id` (`resource_reports_pkey`).
  - `422 validation_error`: invalid `category`, missing `details` when `category == "other"`, or `details > 500` chars (`RES6`).
  - `500`/`503`: masked safely (`SEC6`).

## Config / Env Vars
- None directly.

## Test Notes
- Handler unit tests (`interaction_test.go` using `net/http/httptest` and mock `InteractionServicer`):
  - All 6 endpoints return `401 unauthorized` when `Actor` is missing and `400 validation_error` on `/api/v1/resources/not-a-uuid/...`.
  - `ListMyBookmarks` serializes empty items as `{"items": [], "pagination": {...}}` (never `null`).
  - `AddBookmark` returns `200 OK` `{ "resource_id", "bookmarked": true }`; `RemoveBookmark` returns `204 No Content`.
  - `AddHelpfulVote` and `RemoveHelpfulVote` return `200 OK` with accurate `helpful_count` and `has_voted_helpful` toggle.
  - `CreateReport` rejects unknown JSON fields (`400`), forwards `{ category, details }`, returns `201 Created` with `auto_hidden`, and propagates `409 conflict` on repeat report and `422 validation_error` when `category == "other"` lacks `details`.
