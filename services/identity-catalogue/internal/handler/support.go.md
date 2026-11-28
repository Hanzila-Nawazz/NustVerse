# `services/identity-catalogue/internal/handler/support.go`

## Purpose
HTTP handlers for student support request intake/history and administrator support request queue/review (`PROF4`, `PROF5`, `ADM2`, `ADM4`, `SEC6`, `SEC7`, `20261125000900`, `20261125001200`). Handles batch correction appeals (after a student's one-time self-correction is exhausted), account issue appeals (accessible even by suspended accounts), feedback, and general queries backed by `public.support_requests` and `app_private.review_support_request`.

**Architectural & Contradiction Reconciliation**:
- **Consolidation with `handler/profile.go` and `handler/admin.go`**: In the canonical `blueprint/CHECKLIST.md` layout (`services/identity-catalogue/cmd/server/main.go.md`), student support endpoints (`POST /api/v1/me/support-requests`, `GET /api/v1/me/support-requests`) are served by `ProfileHandler` (`services/identity-catalogue/internal/handler/profile.go`), and admin support endpoints (`GET /api/v1/admin/support-requests`, `POST /api/v1/admin/support-requests/{id}/review`) are served by `AdminHandler` (`services/identity-catalogue/internal/handler/admin.go`). If `handler/support.go` is retained as a dedicated handler module alongside `service/support.go` and `repository/support.go`, it MUST expose the exact canonical `/api/v1` routes, DTOs, roles, and SQL helpers below rather than diverging.
- **Fixes 6 contradictions from the earlier thin stub**:
  1. **Canonical `/api/v1` routes (`client.ts`, `admin.go`, `profile/page.tsx`)**: Replaces `/support`, `/support/me`, `/admin/support`, `/admin/support/:id/review` with `POST /api/v1/me/support-requests`, `GET /api/v1/me/support-requests`, `GET /api/v1/admin/support-requests`, and `POST /api/v1/admin/support-requests/{id}/review`.
  2. **Canonical role code (`"administrator"`, NOT `"Admin"`)**: Aligns with `public.roles.code` (`'student' | 'moderator' | 'administrator'`) in `20261125000200_create_users_and_roles.sql`.
  3. **Suspended-account appeal access (`PROF5`, `20261125000900`, `middleware.ts`)**: Student support routes require an authenticated, verified account with an existing `public.profiles` row (`actor.HasProfile`), and **must NOT reject suspended accounts** (`suspended_at IS NOT NULL`) so suspended users can view status and submit `"account_issue"` appeals.
  4. **Full `support_requests` schema (`20261125000900`, `20261125001200`)**: Replaces legacy `batch_change_requests` assumptions and missing `requested_year` in `service/support.go`. Enforces `category IN ('batch_correction', 'account_issue', 'feedback', 'other')` and `(category = 'batch_correction') = (requested_year IS NOT NULL)` (`support_requests_year_check`).
  5. **Admin review requires `reason` on BOTH approve and reject (`20261125001200`)**: `app_private.review_support_request(actor, request_uuid, approve, reason)` requires non-empty `approve` and non-empty `reason` regardless of whether `approve` is `true` or `false` (`"Decision and reason required"`), returning `204 No Content`.
  6. **Standardized `httputil` / `middleware` / `db` packages**: Uses `services/pkg/httputil` (`DecodeJSON`, `ParseUUIDParam`, `ParsePagination`, `WriteJSON`, `WriteAppError`, `ListResponse`), `services/pkg/middleware` (`Actor`, `ActorFromContext`), and `services/pkg/db` (`AppError`), instead of unimplemented `pkg/response` or `pkg/errors`.

## Imports
- `context`
- `net/http`
- `strings`
- `github.com/google/uuid`
- `github.com/nustverse/nustverse/services/identity-catalogue/internal/repository`
- `github.com/nustverse/nustverse/services/identity-catalogue/internal/service`
- `github.com/nustverse/nustverse/services/pkg/db`
- `github.com/nustverse/nustverse/services/pkg/httputil`
- `github.com/nustverse/nustverse/services/pkg/middleware`

## Exports
```go
package handler

type SupportServicer interface {
	CreateSupportRequest(ctx context.Context, actor middleware.Actor, in service.CreateSupportRequestInput) (repository.SupportRequest, error)
	ListMySupportRequests(ctx context.Context, actor middleware.Actor, limit, offset int) ([]repository.SupportRequest, int64, error)
	ListSupportRequests(ctx context.Context, actor middleware.Actor, filter repository.SupportRequestFilter) ([]repository.SupportRequestAdminView, int64, error)
	ReviewSupportRequest(ctx context.Context, actor middleware.Actor, requestID uuid.UUID, in service.ReviewSupportRequestInput) error
}

type SupportHandler struct {
	svc SupportServicer
}

func NewSupportHandler(svc SupportServicer) *SupportHandler

func (h *SupportHandler) CreateRequest(w http.ResponseWriter, r *http.Request)
func (h *SupportHandler) ListMyRequests(w http.ResponseWriter, r *http.Request)
func (h *SupportHandler) AdminListRequests(w http.ResponseWriter, r *http.Request)
func (h *SupportHandler) AdminReviewRequest(w http.ResponseWriter, r *http.Request)
```

Internal helpers:
```go
func parseOptionalSupportFilterQuery(r *http.Request, name string) *string
```
*(Reuses package-local `actorOrUnauthorized(w, r)` from `services/identity-catalogue/internal/handler/profile.go`.)*

## Connections to Other Files
- Mounted in `services/identity-catalogue/internal/router/router.go` (when `SupportHandler` is used separately from `ProfileHandler`/`AdminHandler`):
  - Student routes under `Authenticate` (no `RequireCompleteProfile` / active-only suspension block, though service checks `actor.EmailVerified && actor.HasProfile`).
  - Admin routes under `Authenticate` + `RequireCompleteProfile` + `RequireRole("administrator")` (matching `services/identity-catalogue/internal/handler/admin.go`).
- Consumes `service.CreateSupportRequestInput` (`services/identity-catalogue/internal/service/profile_service.go`) and `service.ReviewSupportRequestInput` (`services/identity-catalogue/internal/service/admin_service.go`) — or consolidated `services/identity-catalogue/internal/service/support.go`.
- Returns `repository.SupportRequest` (`services/identity-catalogue/internal/repository/profile_repo.go`) and `repository.SupportRequestAdminView` (`services/identity-catalogue/internal/repository/admin_repo.go`).
- Uses `httputil` (`DecodeJSON`, `ParseUUIDParam`, `ParsePagination`, `WriteJSON`, `WriteNoContent`, `WriteAppError`, `ListResponse`, `PageMeta`) from `services/pkg/httputil/response.go`.
- Consumed by `frontend/src/lib/api/client.ts` (`api.profile.createSupportRequest`, `api.profile.listMySupportRequests`, `api.admin.listSupportRequests`, `api.admin.reviewSupportRequest`), `frontend/src/app/profile/page.tsx`, and `frontend/src/app/admin/page.tsx`.

## Endpoints / Logic Owned
- **`POST /api/v1/me/support-requests` (`CreateRequest`)**:
  - Auth: `Authenticate` (`actorOrUnauthorized`). Allows suspended accounts with an existing `public.profiles` row (`actor.HasProfile`) so appeals work (`PROF5`).
  - Request body (`DecodeJSON(w, r, &in, 32<<10)`):
    ```json
    {
      "category": "batch_correction",
      "requested_year": 2024,
      "reason": "Entered 2025 by mistake after already using my self-correction"
    }
    ```
    (`requested_year` is required for `"batch_correction"` and must be omitted/`null` for `"account_issue"`, `"feedback"`, and `"other"`.)
  - Calls `h.svc.CreateSupportRequest(r.Context(), actor, in)`.
  - Response `201 Created`: serialized `repository.SupportRequest`.
- **`GET /api/v1/me/support-requests` (`ListMyRequests`)**:
  - Auth: `Authenticate` (`actorOrUnauthorized`). Allows suspended accounts with `actor.HasProfile`.
  - Query: `page` (default `1`), `per_page` (default `20`, max `50`) via `httputil.ParsePagination(r, 20, 50)`.
  - Calls `h.svc.ListMySupportRequests(r.Context(), actor, perPage, offset)`.
  - Response `200 OK`: `httputil.ListResponse[repository.SupportRequest]` (`{ items, pagination: { page, per_page, total, has_more } }`, normalizing `nil` slice to `[]`).
- **`GET /api/v1/admin/support-requests` (`AdminListRequests`)**:
  - Auth: `Authenticate` + `RequireRole("administrator")`.
  - Query: optional `status` (`"pending" | "approved" | "rejected"`), optional `category` (`"batch_correction" | "account_issue" | "feedback" | "other"`), and `httputil.ParsePagination(r, 20, 50)`.
  - Calls `h.svc.ListSupportRequests(r.Context(), actor, filter)`.
  - Response `200 OK`: `httputil.ListResponse[repository.SupportRequestAdminView]` (includes `requester_name` and `requester_email` for admin resolution).
- **`POST /api/v1/admin/support-requests/{id}/review` (`AdminReviewRequest`)**:
  - Auth: `Authenticate` + `RequireRole("administrator")`.
  - Path param: `id` parsed via `httputil.ParseUUIDParam(r, "id")`.
  - Request body (`DecodeJSON(w, r, &in, 32<<10)`):
    ```json
    {
      "approve": true,
      "reason": "Verified admission letter against SEECS registrar record"
    }
    ```
  - Calls `h.svc.ReviewSupportRequest(r.Context(), actor, requestID, in)`.
  - Response `204 No Content`.

## DB Tables & Columns Touched
- None directly in handler; delegates through service/repo to:
  - `public.support_requests` (`id`, `user_id`, `category`, `requested_year`, `reason`, `status`, `reviewed_by`, `review_reason`, `reviewed_at`, `created_at`) — renamed from `batch_change_requests` in `20261125000900`.
  - `public.profiles` (`id`, `display_name`, `admission_year`, `batch_self_changes`, `suspended_at`) — `admission_year` updated on approved `batch_correction` without altering `batch_self_changes`.
  - `auth.users` (`id`, `email`) — read only in `AdminListRequests` (`SupportRequestAdminView`); never exposed on public endpoints (`SEC7`).
  - `public.audit_log` (`actor_id`, `entity_type`, `entity_id`, `action`, `reason`) — written atomically by `app_private.review_support_request(uuid, uuid, boolean, text)` (`20261125001200`).

## Error Handling
- Missing/invalid JWT `Actor`: `401 unauthorized` via `actorOrUnauthorized`.
- Missing profile row (`!actor.HasProfile`) on `CreateRequest`, or non-administrator calling admin routes: `403 forbidden` via `httputil.WriteAppError`.
- Invalid UUID `{id}`, invalid pagination query, malformed/unknown-field JSON, wrong `Content-Type`, or body `> 32 KiB`: `400`/`413`/`415` via `httputil.WriteAppError`.
- Invalid `category`, missing `requested_year` on `batch_correction`, unexpected `requested_year` on non-`batch_correction`, or blank `reason`: `422 validation_error`.
- Duplicate open `batch_correction` (`support_requests_pending_batch_key` `23505`) or reviewing an already-decided request (`"Request already reviewed"`): `409 conflict`.
- Internal DB errors (`500`/`503`): logged via `slog` with `request_id` without exposing SQL internals (`SEC6`).

## Config / Env Vars
- None directly.

## Test Notes
- Handler unit tests (`support_test.go`) with mock `SupportServicer` and `httptest`:
  - `CreateRequest` allows a suspended actor with `HasProfile == true` to submit `{ "category": "account_issue", "reason": "..." }` and returns `201 Created`.
  - `CreateRequest` rejects unknown JSON fields (`400`), forwards `422` when `batch_correction` omits `requested_year`, and forwards `409` when a pending `batch_correction` already exists.
  - `ListMyRequests` returns `{"items": [], "pagination": {...}}` (never `null`) and defaults pagination to `page=1, per_page=20`.
  - `AdminListRequests` forwards `status` and `category` filters and returns `403` for non-administrators.
  - `AdminReviewRequest` returns `400` on invalid `{id}` UUID, rejects empty `reason` (`422`), and returns `204 No Content` on valid approval/rejection.
