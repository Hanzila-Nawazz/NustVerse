# `services/identity-catalogue/internal/service/support.go`

## Purpose
Business validation, authorization enforcement, and orchestration for student support request intake/history and administrator support request queue/review (`PROF4`, `PROF5`, `ADM2`, `ADM4`, `SEC6`, `SEC7`, `20261125000900`, `20261125001200`). Handles batch-correction appeals (after a student exhausts their single self-service batch change), suspended-account appeals, feedback, and general queries backed by `public.support_requests` and `app_private.review_support_request`.

**Architectural & Contradiction Reconciliation**:
- **Consolidation with `profile_service.go` and `admin_service.go`**: In the canonical `blueprint/CHECKLIST.md` and `services/identity-catalogue/cmd/server/main.go` layout, student support operations (`CreateSupportRequest`, `ListMySupportRequests`) live in `services/identity-catalogue/internal/service/profile_service.go` (`ProfileService`) and administrator queue/review operations (`ListSupportRequests`, `ReviewSupportRequest`) live in `services/identity-catalogue/internal/service/admin_service.go` (`AdminService`). If `service/support.go` is retained as a dedicated service file implementing `handler.SupportServicer` (`services/identity-catalogue/internal/handler/support.go`), it **must** expose the exact canonical methods, inputs, role checks, and schema semantics below without duplicating package-level DTO declarations already owned by `profile_service.go` (`CreateSupportRequestInput`) and `admin_service.go` (`ReviewSupportRequestInput`).
- **Fixes 6 contradictions from the earlier thin stub**:
  1. **Canonical `handler.SupportServicer` contract (`handler/support.go.md`, `profile_repo.go.md`, `admin_repo.go.md`)**: Replaces `SubmitRequest` / `GetMyRequests` / `AdminListPending` / `AdminReview` returning obsolete `*model.SupportRequest` with `CreateSupportRequest(ctx, middleware.Actor, CreateSupportRequestInput) (repository.SupportRequest, error)`, `ListMySupportRequests(ctx, middleware.Actor, limit, offset) ([]repository.SupportRequest, int64, error)`, `ListSupportRequests(ctx, middleware.Actor, repository.SupportRequestFilter) ([]repository.SupportRequestAdminView, int64, error)`, and `ReviewSupportRequest(ctx, middleware.Actor, uuid.UUID, ReviewSupportRequestInput) error`.
  2. **Canonical role code (`"administrator"`, NOT `"Admin"`)**: Enforces `actor.IsActiveStudent() && actor.HasRole("administrator")` matching `public.roles.code` (`'student' | 'moderator' | 'administrator'`) and `app_private.has_role` (`20261125000200`).
  3. **Admin review requires a non-empty `reason` on BOTH approve and reject (`20261125001200`)**: Earlier stub required a reason only when `approve == false`, contradicting `app_private.review_support_request(actor, request_uuid, approve, reason)` (`IF approve IS NULL OR nullif(btrim(reason), '') IS NULL THEN RAISE EXCEPTION 'Decision and reason required'; END IF;`) and `ADM4` audit requirements (`PROJECT_CONTEXT.md`, `application-schema.md`).
  4. **Suspended-account appeal access (`PROF5`, `handler/support.go.md`)**: Student endpoints require `actor.EmailVerified && actor.HasProfile` (since `public.support_requests.user_id` references `public.profiles(id)`), and **must NOT reject `actor.IsSuspended == true`** so suspended students can inspect their history and file `"account_issue"` appeals.
  5. **Full `support_requests` schema & `requested_year` invariant (`20261125000900`)**: Validates `category IN ('batch_correction', 'account_issue', 'feedback', 'other')` and enforces `(category = 'batch_correction') = (requested_year IS NOT NULL)` matching `support_requests_year_check`.
  6. **Actor cache invalidation & standard error types (`services/pkg/db`, `services/pkg/middleware`)**: Returns `*db.AppError` validation/authorization errors and invalidates Redis `auth:actor:{userID}` (or documents short TTL expiry) when an approved `batch_correction` updates `public.profiles.admission_year`.

## Imports
- `context`
- `fmt`
- `log/slog`
- `net/http`
- `strings`
- `time`
- `unicode/utf8`
- `github.com/google/uuid`
- `github.com/redis/go-redis/v9`
- `github.com/nustverse/nustverse/services/identity-catalogue/internal/repository`
- `github.com/nustverse/nustverse/services/pkg/db`
- `github.com/nustverse/nustverse/services/pkg/middleware`

## Exports
```go
package service

// Shared input DTOs in package service (canonically declared in profile_service.go and admin_service.go;
// define here ONLY if profile_service.go / admin_service.go do not declare them):
//   CreateSupportRequestInput { Category string; RequestedYear *int16; Reason string }
//   ReviewSupportRequestInput { Approve bool; Reason string }

type SupportService struct {
	repo   repository.SupportRepository
	rdb    *redis.Client
	logger *slog.Logger
}

func NewSupportService(repo repository.SupportRepository, rdb *redis.Client, logger *slog.Logger) *SupportService
func (s *SupportService) CreateSupportRequest(ctx context.Context, actor middleware.Actor, in CreateSupportRequestInput) (repository.SupportRequest, error)
func (s *SupportService) ListMySupportRequests(ctx context.Context, actor middleware.Actor, limit, offset int) ([]repository.SupportRequest, int64, error)
func (s *SupportService) ListSupportRequests(ctx context.Context, actor middleware.Actor, filter repository.SupportRequestFilter) ([]repository.SupportRequestAdminView, int64, error)
func (s *SupportService) ReviewSupportRequest(ctx context.Context, actor middleware.Actor, requestID uuid.UUID, in ReviewSupportRequestInput) error
```
*(Implements `handler.SupportServicer` in `services/identity-catalogue/internal/handler/support.go`.)*

Internal helpers:
```go
func validateSupportCategory(raw string) (string, bool)
func validateSupportCreateInput(in *CreateSupportRequestInput, now time.Time) map[string]string
func clampSupportPagination(limit, offset int, maxLimit int) (int, int)
func (s *SupportService) invalidateActorCache(ctx context.Context, userID uuid.UUID)
```

## Connections to Other Files
- Implements `handler.SupportServicer` consumed by `services/identity-catalogue/internal/handler/support.go` (or mirrors `ProfileService` in `profile_service.go` + `AdminService` in `admin_service.go`).
- Consumes `repository.SupportRepository`, `repository.SupportRequest`, `repository.SupportRequestAdminView`, `repository.SupportRequestFilter`, and `repository.CreateSupportRequestParams` from `services/identity-catalogue/internal/repository/support.go` (aligned with `profile_repo.go` and `admin_repo.go`).
- Uses `middleware.Actor` (`EmailVerified`, `HasProfile`, `IsActiveStudent`, `HasRole`, `InvalidateActorCache`) from `services/pkg/middleware/auth.go`.
- Uses `*db.AppError` from `services/pkg/db/postgres.go`.
- Constructed in `services/identity-catalogue/cmd/server/main.go` (when standalone `SupportService` is wired rather than unified `ProfileService` + `AdminService`).

## Endpoints / Logic Owned
*(Service layer — owns no HTTP routes directly; invoked by `SupportHandler` for `/api/v1/me/support-requests` and `/api/v1/admin/support-requests*`.)*

- **`CreateSupportRequest` (`PROF4`, `PROF5`, `20261125000900`)**:
  - Verifies `actor.UserID != uuid.Nil` and `actor.EmailVerified` (`403 email_not_verified` if false).
  - Verifies `actor.HasProfile` (`403 profile_incomplete`, `"Complete your initial profile before submitting a support request"`, because `public.support_requests.user_id` has a foreign key to `public.profiles(id)`). Explicitly **allows suspended accounts** (`actor.IsSuspended == true`) so appeals work (`PROF5`).
  - Normalizes `in.Category = strings.ToLower(strings.TrimSpace(in.Category))`; must be in `{"batch_correction", "account_issue", "feedback", "other"}`.
  - Validates `RequestedYear` parity (`support_requests_year_check`):
    - If `Category == "batch_correction"`: `in.RequestedYear != nil` and `1900 <= *in.RequestedYear <= int16(now.Year()+1)`.
    - Otherwise: `in.RequestedYear == nil` (`422 validation_error` if supplied for non-batch categories).
  - Trims `in.Reason`; requires `1..2000` UTF-8 runes (`422 validation_error` on blank or oversized reason).
  - Calls `s.repo.CreateSupportRequest` (which relies on partial unique index `support_requests_pending_batch_key` to prevent concurrent duplicate pending `batch_correction` requests per user while allowing concurrent `account_issue` / `feedback` / `other` tickets).
- **`ListMySupportRequests` (`PROF5`)**:
  - Verifies `actor.EmailVerified && actor.HasProfile` (allows suspended accounts with a profile so they can track open appeal status).
  - Clamps `limit` to `[1, 50]` (default `20`) and `offset >= 0`.
  - Calls `s.repo.ListSupportRequestsByUser(ctx, actor.UserID, limit, offset)`, normalizing `nil` slice to `[]repository.SupportRequest{}`.
- **`ListSupportRequests` (`ADM2`, `ADM4`, `PROF5`)**:
  - Defense-in-depth check: `actor.IsActiveStudent() && actor.HasRole("administrator")` (`403 forbidden` otherwise).
  - Validates optional `filter.Status` (`"pending" | "approved" | "rejected"`) and optional `filter.Category` (`"batch_correction" | "account_issue" | "feedback" | "other"`), returning `422 validation_error` on unknown enum values.
  - Clamps `filter.Limit` to `[1, 50]` (default `20`) and `filter.Offset >= 0`.
  - Calls `s.repo.ListSupportRequests(ctx, filter)`, normalizing `nil` slice to `[]repository.SupportRequestAdminView{}`.
- **`ReviewSupportRequest` (`PROF5`, `ADM2`, `ADM4`, `20261125001200`)**:
  - Defense-in-depth check: `actor.IsActiveStudent() && actor.HasRole("administrator")` (`403 forbidden` otherwise).
  - Validates `requestID != uuid.Nil` (`400`/`422`).
  - Trims `in.Reason` and requires `1..500` UTF-8 runes for **both** approvals (`in.Approve == true`) and rejections (`in.Approve == false`), matching `app_private.review_support_request`.
  - Calls `s.repo.ReviewSupportRequest(ctx, actor.UserID, requestID, in.Approve, trimmedReason)` (which executes `SELECT app_private.review_support_request($1, $2, $3, $4)` inside `WithTx`, updating `public.profiles.admission_year` if approved `batch_correction`, updating `support_requests`, and appending to `public.audit_log`).
  - When `in.Approve` is true and the reviewed request belongs to a `batch_correction` (when requester `user_id` is returned or fetched by the repository), invalidates Redis `auth:actor:{requesterID}` best-effort so cached `AdmissionYear` updates immediately.

## DB Tables & Columns Touched
Delegates all PostgreSQL reads/writes through `repository.SupportRepository`:
- `public.support_requests` (`id`, `user_id`, `category`, `requested_year`, `reason`, `status`, `reviewed_by`, `review_reason`, `reviewed_at`, `created_at`) — renamed from `batch_change_requests` in `20261125000900`.
- `public.profiles` (`id`, `display_name`, `admission_year`, `batch_self_changes`, `suspended_at`) — `admission_year` updated by `app_private.review_support_request` on approved `batch_correction` without altering `batch_self_changes`.
- `auth.users` (`id`, `email`) — joined only for `SupportRequestAdminView` (`ListSupportRequests`); never returned on student/public endpoints (`SEC7`).
- `public.audit_log` (`id`, `actor_id`, `entity_type`, `entity_id`, `action`, `reason`, `details`, `created_at`) — inserted atomically by `app_private.review_support_request`.
- Calls `app_private.review_support_request(actor uuid, request_uuid uuid, approve boolean, reason text)` (`20261125001200`) and `app_private.has_role(uuid, 'administrator')` (`20261125000200`).

## Error Handling
- Pre-DB validation errors return `*db.AppError` with `HTTPStatus: 422`, `Code: "validation_error"`, and field details (`category`, `requested_year`, `reason`, `status`).
- Missing verification returns `403 email_not_verified`; missing profile row returns `403 profile_incomplete`; non-administrator calling admin methods returns `403 forbidden`.
- Propagates repository-mapped `*db.AppError` values untouched (`404 not_found` for unknown `requestID`, `409 conflict` for duplicate pending `batch_correction` or `"Request already reviewed"`).
- Redis cache invalidation errors log via `s.logger.Warn` and never fail an already-committed PostgreSQL transaction.

## Config / Env Vars
- None directly; uses `time.Now().UTC()` / `Asia/Karachi` calendar year bounds for `requested_year` sanity checks and optional `*redis.Client` configured at startup (`REDIS_ADDR`, `STATUS_CACHE_TTL`).

## Test Notes
- Pure unit tests (`support_test.go`) with mock `SupportRepository`:
  - `CreateSupportRequest` succeeds for a suspended actor (`IsSuspended: true`, `EmailVerified: true`, `HasProfile: true`) submitting `category: "account_issue"` with `RequestedYear: nil`.
  - `CreateSupportRequest` rejects `!actor.HasProfile` (`403`), `batch_correction` without `requested_year` (`422`), `feedback` with non-nil `requested_year` (`422`), unknown category (`422`), and whitespace-only `reason` (`422`).
  - `ListSupportRequests` and `ReviewSupportRequest` reject `student` and non-admin `moderator` actors (`403 forbidden`), even if called directly without router middleware.
  - `ReviewSupportRequest` rejects blank `reason` (`422`) when `Approve == true` AND when `Approve == false`, and invokes `repo.ReviewSupportRequest` with trimmed reason on valid inputs.
