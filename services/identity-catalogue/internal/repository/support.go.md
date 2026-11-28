# `services/identity-catalogue/internal/repository/support.go`

## Purpose
PostgreSQL data-access repository for `public.support_requests` (`PROF4`, `PROF5`, `ADM2`, `ADM4`, `SEC6`, `SEC7`, `20261125000200`, `20261125000900`, `20261125001200`). Handles intake and history for student batch-correction appeals, suspended-account appeals, feedback, and general queries, plus administrator queue filtering and atomic review execution via `app_private.review_support_request`.

**Architectural & Contradiction Reconciliation**:
- **Consolidation with `profile_repo.go` and `admin_repo.go` (`blueprint/CHECKLIST.md`)**: In the canonical consolidated layout (`services/identity-catalogue/cmd/server/main.go.md`), student support methods (`CreateSupportRequest`, `ListSupportRequestsByUser`) live on `ProfileRepo` (`services/identity-catalogue/internal/repository/profile_repo.go`) and administrator queue/review methods (`ListSupportRequests`, `ReviewSupportRequest`) live on `AdminRepo` (`services/identity-catalogue/internal/repository/admin_repo.go`), alongside DTOs `SupportRequest`, `CreateSupportRequestParams`, `SupportRequestAdminView`, and `SupportRequestFilter`. If `repository/support.go` is retained as a dedicated repository implementing `SupportRepository` for `service/support.go`, it MUST reuse those shared structs in `package repository` without redeclaring duplicate types.
- **Fixes 6 contradictions from the earlier thin stub**:
  1. **Canonical `SupportRepository` interface & DTOs (`service/support.go.md`, `profile_repo.go.md`, `admin_repo.go.md`)**: Replaces `Create(ctx, requesterID, category, reason) (*model.SupportRequest, error)`, `GetByID`, `ListForRequester`, `ListPending`, and `Review` with `CreateSupportRequest`, `ListSupportRequestsByUser`, `ListSupportRequests`, `ReviewSupportRequest`, and `GetSupportRequestTarget` (returning `user_id` & `category` for Redis actor-cache invalidation on approved `batch_correction`).
  2. **Includes `requested_year` & `support_requests_year_check` parity (`20261125000900`)**: Earlier stub omitted `requested_year` completely from `Create`. `INSERT INTO public.support_requests` accepts `(user_id, category, requested_year, reason)` enforcing `(category = 'batch_correction') = (requested_year IS NOT NULL)`.
  3. **Admin queue filters & `SupportRequestAdminView` (`admin_repo.go.md`, `SEC7`)**: `ListSupportRequests` accepts `SupportRequestFilter{Status, Category, Limit, Offset}` (not pending-only) and joins `public.profiles` + `auth.users` (`requester_name`, `requester_email`) for administrator resolution only, ordered oldest-pending first.
  4. **Exact `app_private.review_support_request` behavior (`20261125001200`)**: Requires non-null `approve` AND non-blank `reason` on both approvals and rejections, updates `public.profiles.admission_year` on approved `batch_correction` without altering `batch_self_changes`, sets `reviewed_by`, `reviewed_at`, `review_reason = btrim(reason)`, and appends to `public.audit_log` (`entity_type = 'support_request'`) atomically.
  5. **Uses `*db.Pool` (`services/pkg/db/postgres.go`)**: Executes inside `WithTx` / `WithReadTx` and maps SQLSTATE errors (`23505`, `23503`, `23514`, `42501`, `P0001`, `P0002`) via `db.MapPGError`.
  6. **Accurate `batch_self_changes` interaction (`20261125000200`, `20261125000900`)**: Batch correction requests remain admin-reviewed after or instead of the student's single self-change, and admin approval does not consume `batch_self_changes`.

## Imports
- `context`
- `errors`
- `net/http`
- `time`
- `github.com/google/uuid`
- `github.com/jackc/pgx/v5`
- `github.com/nustverse/nustverse/services/pkg/db`

## Exports
*(Reuses `SupportRequest`, `CreateSupportRequestParams`, `SupportRequestAdminView`, and `SupportRequestFilter` declared in `profile_repo.go` / `admin_repo.go` within `package repository`; define here ONLY if those files do not declare them.)*

```go
package repository

type SupportRepository interface {
	CreateSupportRequest(ctx context.Context, params CreateSupportRequestParams) (SupportRequest, error)
	ListSupportRequestsByUser(ctx context.Context, userID uuid.UUID, limit, offset int) ([]SupportRequest, int64, error)
	ListSupportRequests(ctx context.Context, filter SupportRequestFilter) ([]SupportRequestAdminView, int64, error)
	ReviewSupportRequest(ctx context.Context, actorID, requestID uuid.UUID, approve bool, reason string) error
	GetSupportRequestTarget(ctx context.Context, requestID uuid.UUID) (userID uuid.UUID, category string, err error)
}

type SupportRepo struct {
	pool *db.Pool
}

func NewSupportRepo(pool *db.Pool) *SupportRepo
func (r *SupportRepo) CreateSupportRequest(ctx context.Context, params CreateSupportRequestParams) (SupportRequest, error)
func (r *SupportRepo) ListSupportRequestsByUser(ctx context.Context, userID uuid.UUID, limit, offset int) ([]SupportRequest, int64, error)
func (r *SupportRepo) ListSupportRequests(ctx context.Context, filter SupportRequestFilter) ([]SupportRequestAdminView, int64, error)
func (r *SupportRepo) ReviewSupportRequest(ctx context.Context, actorID, requestID uuid.UUID, approve bool, reason string) error
func (r *SupportRepo) GetSupportRequestTarget(ctx context.Context, requestID uuid.UUID) (uuid.UUID, string, error)
```

## Connections to Other Files
- Uses `db.Pool` (`WithTx`, `WithReadTx`, `MapPGError`) from `services/pkg/db/postgres.go`.
- Shares `SupportRequest`, `CreateSupportRequestParams` (`services/identity-catalogue/internal/repository/profile_repo.go`) and `SupportRequestAdminView`, `SupportRequestFilter` (`services/identity-catalogue/internal/repository/admin_repo.go`).
- Consumed by `services/identity-catalogue/internal/service/support.go` (or unified `ProfileService` in `profile_service.go` + `AdminService` in `admin_repo.go`), backing `services/identity-catalogue/internal/handler/support.go` / `profile.go` / `admin.go`.
- Calls PostgreSQL schema and functions from `supabase/migrations/20261125000200_create_users_and_roles.sql`, `20261125000900_generalize_support_requests.sql`, and `20261125001200_fix_support_review_reason.sql`.

## Endpoints / Logic Owned
*(Repository layer — owns no HTTP routes directly; executes parameterized PostgreSQL queries.)*
- **`CreateSupportRequest` (`PROF4`, `PROF5`, `20261125000900`)**:
  - Inside `r.pool.WithTx`:
    ```sql
    INSERT INTO public.support_requests (user_id, category, requested_year, reason)
    VALUES ($1, $2, $3, $4)
    RETURNING id, user_id, category, requested_year, reason, status, reviewed_by, review_reason, reviewed_at, created_at
    ```
  - Relies on partial unique index `support_requests_pending_batch_key` to allow at most one `pending` `batch_correction` per user while permitting multiple `account_issue`, `feedback`, or `other` requests.
- **`ListSupportRequestsByUser` (`PROF5`)**:
  - Inside `r.pool.WithReadTx`:
    ```sql
    SELECT id, user_id, category, requested_year, reason, status,
           reviewed_by, review_reason, reviewed_at, created_at,
           count(*) OVER() AS total_count
    FROM public.support_requests
    WHERE user_id = $1
    ORDER BY created_at DESC, id DESC
    LIMIT $2 OFFSET $3
    ```
    (Runs `SELECT count(*) FROM public.support_requests WHERE user_id = $1` fallback if `offset > 0` yields 0 rows; returns `[]SupportRequest{}` when empty.)
- **`ListSupportRequests` (`ADM2`, `ADM4`, `PROF5`, `SEC7`)**:
  - Inside `r.pool.WithReadTx`, joins `public.support_requests sr JOIN public.profiles p ON p.id = sr.user_id JOIN auth.users u ON u.id = sr.user_id` filtered by optional `status` and `category`, ordered oldest-pending first (`CASE WHEN sr.status = 'pending' THEN 0 ELSE 1 END, CASE WHEN sr.status = 'pending' THEN sr.created_at END ASC, sr.created_at DESC, sr.id DESC`) with `LIMIT $3 OFFSET $4`.
- **`ReviewSupportRequest` (`PROF5`, `ADM2`, `ADM4`, `20261125001200`)**:
  - Inside `r.pool.WithTx`, executes:
    ```sql
    SELECT app_private.review_support_request($1, $2, $3, $4)
    ```
    passing `(actorID, requestID, approve, reason)`. The SQL function verifies `app_private.has_role(actor, 'administrator')`, requires non-blank `reason`, locks the row `FOR UPDATE`, updates `public.profiles.admission_year` if `approve AND category = 'batch_correction'`, updates `status`, `reviewed_by`, `reviewed_at`, `review_reason = btrim(review_support_request.reason)`, and inserts `audit_log` (`entity_type = 'support_request'`, `action = 'approved' | 'rejected'`).
- **`GetSupportRequestTarget`**:
  - Inside `r.pool.WithReadTx`, queries `SELECT user_id, category FROM public.support_requests WHERE id = $1` so `SupportService` can invalidate Redis `auth:actor:{userID}` immediately when a `batch_correction` is approved.

## DB Tables & Columns Touched
- `public.support_requests` (`id`, `user_id`, `category`, `requested_year`, `reason`, `status`, `reviewed_by`, `review_reason`, `reviewed_at`, `created_at`) — renamed from `batch_change_requests` in `20261125000900`.
- `public.profiles` (`id`, `display_name`, `admission_year`, `batch_self_changes`) — `admission_year` updated by `app_private.review_support_request` on approved `batch_correction`.
- `auth.users` (`id`, `email`) — read only in admin-scoped `ListSupportRequests`.
- `public.audit_log` (`actor_id`, `entity_type`, `entity_id`, `action`, `reason`) — written atomically by `app_private.review_support_request`.
- Functions invoked: `app_private.review_support_request(uuid, uuid, boolean, text)` (`20261125001200`) and `app_private.has_role(uuid, text)` (`20261125000200`).

## Error Handling
- Maps all PostgreSQL errors via `db.MapPGError(err)`:
  - `pgx.ErrNoRows` / SQLSTATE `P0002` -> `404 not_found` (`"Support request not found"`).
  - SQLSTATE `23505` (`support_requests_pending_batch_key`) -> `409 conflict` (`"A batch correction request is already pending review"`).
  - SQLSTATE `23503` (missing `public.profiles` row for `user_id`) -> `403 profile_incomplete`.
  - SQLSTATE `23514` (`support_requests_category_check`, `support_requests_year_check`, non-empty `reason` check) -> `422 validation_error`.
  - SQLSTATE `42501` (`"Administrator required"`) -> `403 forbidden`.
  - SQLSTATE `P0001` (`"Request already reviewed"` -> `409 conflict`; `"Decision and reason required"` -> `422 validation_error`).
- Returns non-nil slices (`[]SupportRequest{}`, `[]SupportRequestAdminView{}`) when zero rows match.

## Config / Env Vars
- None directly; receives `*db.Pool` configured via `DATABASE_URL` in `services/identity-catalogue/cmd/server/main.go`.

## Test Notes
- Integration tests against disposable PostgreSQL 17.12 (`supabase/migrations/20261125000100`–`20261125001200`):
  - `CreateSupportRequest` inserts `batch_correction` with `requested_year`, rejects a second simultaneous pending `batch_correction` with `409 conflict`, and allows concurrent `account_issue` / `feedback` / `other` tickets with `requested_year = NULL`.
  - `CreateSupportRequest` succeeds for a suspended student (`profiles.suspended_at IS NOT NULL`) submitting an `account_issue` appeal.
  - `ReviewSupportRequest` approves a `batch_correction`, updates `profiles.admission_year` without changing `batch_self_changes`, saves distinct `reason` (student) and `review_reason` (admin per `20261125001200`), writes `public.audit_log`, rejects repeat review (`409`), and rejects blank `reason` (`422`) even on approval.
  - Non-admin actor calling `ReviewSupportRequest` fails with `403 forbidden` (`42501`).
