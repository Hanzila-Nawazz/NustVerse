# `services/identity-catalogue/internal/service/profile_service.go`

## Purpose
Implements business validation, access-state enforcement, privacy rules, and Redis actor-cache invalidation for student profile onboarding, self-service updates, one-time admission batch self-correction, privacy-masked public profile lookup, and student support requests (`PROF1-6`, `SEC6`, `SEC7`, `20261125000200`, `20261125000900`). Sits between `services/identity-catalogue/internal/handler/profile.go` and `services/identity-catalogue/internal/repository/profile_repo.go`.

**Architectural & Contradiction Reconciliation**:
- **Structured field-level validation (`db.AppError` vs `httputil.WriteValidationError`)**: `services/pkg/db/postgres.go` defines `db.AppError` with `HTTPStatus`, `Code`, `Message`, `Retryable`, and `Cause` (no `Details` map), while `frontend/src/app/onboarding/page.tsx` and `frontend/src/app/profile/page.tsx` map `err.details` (`display_name`, `programme_id`, `admission_year`, `section`, `residence`, `category`, `requested_year`, `reason`) onto inline field errors. Exporting `ValidationError` (wrapping `*db.AppError{HTTPStatus: 422, Code: "validation_error"}` with `Fields map[string]string`) allows `handler/profile.go` to emit field-level `details` via `httputil.WriteValidationError` while preserving `*db.AppError` `errors.As` compatibility.
- **Suspended-account appeal access (`PROF5`, `20261125000900`)**: `CreateSupportRequest` and `ListMySupportRequests` explicitly require `actor.EmailVerified && actor.HasProfile` while **permitting** `actor.IsSuspended == true`, so suspended students can inspect their `suspension_reason` and submit/track `"account_issue"` appeals.
- **Partial-profile & immutable-programme checks (`UpsertMe`)**: Checks `actor.ProgrammeID == nil` and `actor.AdmissionYear == nil` (not solely `!actor.HasProfile`) when requiring initial `ProgrammeID` / `AdmissionYear`, and rejects attempts to change an already-set `ProgrammeID` or `AdmissionYear` with `409 conflict`.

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

type ValidationError struct {
	Message string
	Fields  map[string]string
}

func (e *ValidationError) Error() string
func (e *ValidationError) Unwrap() error // returns *db.AppError{HTTPStatus: 422, Code: "validation_error", Message: e.Message}

type UpsertProfileInput struct {
	DisplayName   string     `json:"display_name"`
	ProgrammeID   *uuid.UUID `json:"programme_id,omitempty"`
	AdmissionYear *int16     `json:"admission_year,omitempty"`
	Section       *string    `json:"section,omitempty"`
	Residence     *string    `json:"residence,omitempty"`
	ShowSection   bool       `json:"show_section"`
	ShowResidence bool       `json:"show_residence"`
}

type CreateSupportRequestInput struct {
	Category      string `json:"category"` // "batch_correction" | "account_issue" | "feedback" | "other"
	RequestedYear *int16 `json:"requested_year,omitempty"`
	Reason        string `json:"reason"`
}

type ProfileService struct {
	repo   repository.ProfileRepository
	rdb    *redis.Client
	logger *slog.Logger
}

func NewProfileService(repo repository.ProfileRepository, rdb *redis.Client, logger *slog.Logger) *ProfileService
func (s *ProfileService) GetMyProfile(ctx context.Context, actor middleware.Actor) (repository.MyProfile, error)
func (s *ProfileService) UpsertMe(ctx context.Context, actor middleware.Actor, input UpsertProfileInput) (repository.MyProfile, error)
func (s *ProfileService) ChangeOwnBatch(ctx context.Context, actor middleware.Actor, newYear int16) (repository.MyProfile, error)
func (s *ProfileService) GetPublicProfile(ctx context.Context, actor middleware.Actor, targetUserID uuid.UUID) (repository.PublicProfile, error)
func (s *ProfileService) CreateSupportRequest(ctx context.Context, actor middleware.Actor, input CreateSupportRequestInput) (repository.SupportRequest, error)
func (s *ProfileService) ListMySupportRequests(ctx context.Context, actor middleware.Actor, limit, offset int) ([]repository.SupportRequest, int64, error)
```

*(Note on `GetPublicProfile` signature alignment: `services/identity-catalogue/internal/handler/profile.go.md` currently lists `GetPublicProfile(ctx, targetUserID)` without `actor`; keep or pass `actor` consistently between `handler/profile.go` and `profile_service.go` — if `router.go` enforces `Authenticate + RequireCompleteProfile`, passing `actor` provides defense-in-depth `actor.IsActiveStudent()` enforcement inside the service layer, matching `AdminService` and `CatalogueService`.)*

Internal helpers:
```go
var karachiLocation = mustLoadKarachiLocation()

func mustLoadKarachiLocation() *time.Location
func currentKarachiYear() int16
func validateUpsertProfile(actor middleware.Actor, input *UpsertProfileInput) map[string]string
func validateAdmissionYear(year int16) bool
func validateSupportRequest(input *CreateSupportRequestInput) map[string]string
func newValidationError(msg string, fields map[string]string) error
func (s *ProfileService) invalidateActor(ctx context.Context, userID uuid.UUID)
```

## Connections to Other Files
- Consumes `repository.ProfileRepository` and DTOs (`MyProfile`, `PublicProfile`, `UpsertProfileParams`, `SupportRequest`, `CreateSupportRequestParams`) from `services/identity-catalogue/internal/repository/profile_repo.go`.
- Uses `middleware.Actor`, `middleware.Actor.IsActiveStudent`, and `middleware.InvalidateActorCache` from `services/pkg/middleware/auth.go`.
- Uses `*db.AppError` from `services/pkg/db/postgres.go`.
- Consumed by `services/identity-catalogue/internal/handler/profile.go` (and `services/identity-catalogue/internal/handler/support.go` if split support handler is enabled).
- Constructed in `services/identity-catalogue/cmd/server/main.go`.
- Cache invalidation synchronizes Redis `auth:actor:{userID}` with `frontend/src/app/onboarding/page.tsx` and `frontend/src/app/profile/page.tsx`.

## Endpoints / Logic Owned
- **`GetMyProfile`**:
  - Allowed for any authenticated `actor` (`actor.UserID != uuid.Nil`), including `!actor.EmailVerified`, `!actor.HasProfile`, and `actor.IsSuspended == true`, so `/verify`, `/onboarding`, and `/profile?suspended=1` render authoritative account state.
  - Calls `s.repo.GetMyProfile(ctx, actor.UserID)` and normalizes `nil` `Roles` to `[]string{}`.
- **`UpsertMe` (`PROF1-3`)**:
  - Defense-in-depth gate:
    - If `!actor.EmailVerified` -> `403 email_not_verified`.
    - If `actor.IsSuspended` -> `403 account_suspended`.
  - Input normalization & field validation (`422 validation_error` via `*ValidationError`):
    - Trims `DisplayName`; requires `1 <= utf8.RuneCountInString(DisplayName) <= 120` (matches `length(btrim(display_name)) BETWEEN 1 AND 120`).
    - Trims optional `Section`; if empty after trim sets `nil`, otherwise requires `1 <= utf8.RuneCountInString(*Section) <= 30` (matches `length(section) BETWEEN 1 AND 30`).
    - Trims optional `Residence`; if empty sets `nil`, otherwise requires `"hostellite"` or `"day_scholar"`.
    - If `!actor.HasProfile || actor.ProgrammeID == nil`: requires non-nil, non-`uuid.Nil` `ProgrammeID` (`fields["programme_id"]`).
    - If `!actor.HasProfile || actor.AdmissionYear == nil`: requires `AdmissionYear != nil` and `validateAdmissionYear(*AdmissionYear)` (`1900 <= year <= currentKarachiYear() + 1`).
    - If `actor.ProgrammeID != nil && input.ProgrammeID != nil && *input.ProgrammeID != *actor.ProgrammeID`: returns `409 conflict` (`"Programme changes require administrator support"`).
    - If `actor.AdmissionYear != nil && input.AdmissionYear != nil && *input.AdmissionYear != *actor.AdmissionYear`: returns `409 conflict` (`"Use batch self-correction or submit a support request to change your admission year"`).
  - Calls `s.repo.UpsertOwnProfile(ctx, params)`, then invokes `s.invalidateActor(ctx, actor.UserID)` so subsequent requests immediately see `HasProfile = true`, `ProgrammeID`, `AdmissionYear`, and `'student'` role.
- **`ChangeOwnBatch` (`PROF4`)**:
  - Requires `actor.IsActiveStudent()` (`403 forbidden` / `profile_incomplete`).
  - Validates `validateAdmissionYear(newYear)` (`1900 <= newYear <= currentKarachiYear() + 1`; `422 validation_error` otherwise).
  - Calls `s.repo.ChangeOwnBatch(ctx, actor.UserID, newYear)` (executes `app_private.change_own_batch`, enforcing max 1 self-change via `batch_self_changes`).
  - Calls `s.invalidateActor(ctx, actor.UserID)`, then returns fresh `s.repo.GetMyProfile(ctx, actor.UserID)`.
- **`GetPublicProfile` (`PROF3`, `PROF6`, `SEC7`)**:
  - Requires `actor.IsActiveStudent()` (`403`) and `targetUserID != uuid.Nil` (`400 validation_error`).
  - Calls `s.repo.GetPublicProfile(ctx, targetUserID)` (reads `public.profile_directory`, never returns `email`, masks `section`/`residence` per `show_section`/`show_residence`, includes `published_resource_count` and `helpful_vote_total`).
- **`CreateSupportRequest` (`PROF5`, `20261125000900`)**:
  - Requires `actor.EmailVerified` (`403 email_not_verified`) and `actor.HasProfile` (`403 profile_incomplete` with `"Complete your initial profile before submitting a support request"`, because `support_requests.user_id` references `public.profiles(id)`). Explicitly **allows** `actor.IsSuspended == true` so suspended students can submit appeals.
  - Validates `Category` in `{"batch_correction", "account_issue", "feedback", "other"}`.
  - Validates `RequestedYear` is non-nil and `validateAdmissionYear(*RequestedYear)` **if and only if** `Category == "batch_correction"` (matching `support_requests_year_check`).
  - Trims `Reason` and requires `1 <= utf8.RuneCountInString(Reason) <= 2000`.
  - Calls `s.repo.CreateSupportRequest(...)`.
- **`ListMySupportRequests` (`PROF5`, `PER4`)**:
  - Requires `actor.EmailVerified` (`403 email_not_verified`); allows suspended and active profiled users.
  - Clamps `limit` to `[1, 50]` (default `20`) and `offset >= 0`.
  - Calls `s.repo.ListSupportRequestsByUser(ctx, actor.UserID, limit, offset)`.

## DB Tables & Columns Touched
Delegates all SQL to `repository.ProfileRepository` (`services/identity-catalogue/internal/repository/profile_repo.go`):
- `auth.users` (`id`, `email`, `email_confirmed_at` — `GetMyProfile` only)
- `public.profiles` (`id`, `display_name`, `programme_id`, `admission_year`, `section`, `residence`, `show_section`, `show_residence`, `batch_self_changes`, `suspended_at`, `suspension_reason`, `created_at`, `updated_at`)
- `public.profile_directory` (`id`, `display_name`, `programme_id`, `school_id`, `campus_id`, `admission_year`, `section`, `residence`, `year_tag`)
- `public.programmes`, `public.schools`, `public.campuses`, `public.user_roles`, `public.moderator_scopes`
- `public.resources`, `public.helpful_votes` (`PROF6` aggregate counts)
- `public.support_requests` (`id`, `user_id`, `category`, `requested_year`, `reason`, `status`, `reviewed_by`, `review_reason`, `reviewed_at`, `created_at`)
- SQL function `app_private.change_own_batch(uuid, smallint)`
- Redis key `auth:actor:{userID}` invalidated via `middleware.InvalidateActorCache`.

## Error Handling
- Field validation failures return `*ValidationError` (wrapping `*db.AppError` with `HTTPStatus: 422`, `Code: "validation_error"`, and `Fields map[string]string`) before opening DB transactions.
- Authorization/state failures return `*db.AppError`: `403 email_not_verified`, `403 account_suspended`, `403 profile_incomplete`, `403 forbidden`, or `409 conflict` (immutable programme/batch change via `UpsertMe`).
- Repository errors (`403`, `404`, `409`, `422`, `500`, `503`) propagate untouched.
- Redis `InvalidateActorCache` errors are logged at `slog.Warn` and never roll back or fail an already-committed PostgreSQL write (`StatusCacheTTL` is short, e.g., `15s`).

## Config / Env Vars
- None directly; uses `Asia/Karachi` calendar year (`public.platform_settings.upload_timezone`) for admission year upper-bound checks (`currentKarachiYear() + 1`), and relies on `REDIS_ADDR` / `STATUS_CACHE_TTL` via `s.rdb` when wired in `cmd/server/main.go`.

## Test Notes
- Pure unit tests (`profile_service_test.go`) with mock `ProfileRepository` and `miniredis`:
  - `UpsertMe` rejects blank `display_name`, `display_name > 120` runes, invalid `residence` (`"off_campus"`), `section > 30` runes, or missing `programme_id` / `admission_year` during onboarding (`*ValidationError` with exact `Fields` keys), and rejects changing an already-set `programme_id` with `409`.
  - `UpsertMe` normalizes whitespace-only `section` / `residence` to `nil` and deletes `auth:actor:{userID}` from Redis on success.
  - `ChangeOwnBatch` rejects `1899` and `currentKarachiYear() + 2` (`422`), rejects incomplete/suspended actors (`403`), and invalidates `auth:actor:{userID}` on success.
  - `CreateSupportRequest` allows `actor.IsSuspended == true` with `category: "account_issue"` and `requested_year: nil`, rejects `!actor.HasProfile` (`403`), rejects `"batch_correction"` without `requested_year` (`422`), rejects `"account_issue"` with non-nil `requested_year` (`422`), and rejects blank `reason` (`422`).
  - `GetPublicProfile` rejects inactive actors (`403`) and `uuid.Nil` (`400`).
