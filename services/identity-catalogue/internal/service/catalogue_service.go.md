# `services/identity-catalogue/internal/service/catalogue_service.go`

## Purpose
Implements business validation, actor-scope enforcement, pagination/query normalization, and orchestration for academic catalogue browsing, allowed registration domain verification (`AUTH1`), and the two-stage student -> moderator -> administrator catalogue request workflow (`CAT1-6`, `SRCH1-2`, `UPL1`, `UPL6`, `MOD1-2`, `20261125000100`, `20261125000400`, `20261125000800`, `20261125001100`). Implements `CatalogueServicer` (`services/identity-catalogue/internal/service/catalogue.go`), sitting between `handler/catalogue.go` + `handler/auth_hook.go` and `repository/catalogue_repo.go`.

## Imports
- `context`
- `log/slog`
- `net/http`
- `strings`
- `unicode/utf8`
- `github.com/google/uuid`
- `github.com/nustverse/nustverse/services/identity-catalogue/internal/repository`
- `github.com/nustverse/nustverse/services/pkg/db`
- `github.com/nustverse/nustverse/services/pkg/middleware`

## Exports
```go
package service

type CreateCatalogueRequestInput struct {
	ResourceID   *uuid.UUID `json:"resource_id,omitempty"`
	Kind         string     `json:"kind"` // "course" | "instructor" | "term" | "resource_type"
	ProposedName string     `json:"proposed_name"`
	ProposedCode *string    `json:"proposed_code,omitempty"`
	Details      *string    `json:"details,omitempty"`
}

type ReviewCatalogueRequestInput struct {
	Decision   string     `json:"decision"` // "pending_admin" | "approved" | "rejected"
	Reason     string     `json:"reason"`
	ResolvedID *uuid.UUID `json:"resolved_id,omitempty"`
}

type CatalogueService struct {
	repo   repository.CatalogueRepository
	logger *slog.Logger
}

func NewCatalogueService(repo repository.CatalogueRepository, logger *slog.Logger) *CatalogueService

func (s *CatalogueService) IsAllowedRegistrationEmail(ctx context.Context, email string) (bool, error)
func (s *CatalogueService) ListAllowedDomains(ctx context.Context) ([]string, error)

func (s *CatalogueService) ListCampuses(ctx context.Context, includeInactive bool) ([]repository.Campus, error)
func (s *CatalogueService) ListSchools(ctx context.Context, campusID *uuid.UUID, includeInactive bool) ([]repository.School, error)
func (s *CatalogueService) ListProgrammes(ctx context.Context, schoolID *uuid.UUID, includeInactive bool) ([]repository.Programme, error)
func (s *CatalogueService) ListCourses(ctx context.Context, filter repository.CourseFilter) ([]repository.Course, int64, error)
func (s *CatalogueService) GetCourse(ctx context.Context, courseID uuid.UUID) (repository.CourseDetail, error)
func (s *CatalogueService) ListInstructors(ctx context.Context, filter repository.InstructorFilter) ([]repository.Instructor, int64, error)
func (s *CatalogueService) ListTerms(ctx context.Context) ([]repository.Term, error)
func (s *CatalogueService) ListResourceTypes(ctx context.Context, includeInactive bool) ([]repository.ResourceType, error)
func (s *CatalogueService) ListOfferings(ctx context.Context, filter repository.OfferingFilter) ([]repository.CourseOffering, int64, error)
func (s *CatalogueService) ListTags(ctx context.Context, includeInactive bool) ([]repository.Tag, error)

func (s *CatalogueService) CreateRequest(ctx context.Context, actor middleware.Actor, input CreateCatalogueRequestInput) (repository.CatalogueRequest, error)
func (s *CatalogueService) ListMyRequests(ctx context.Context, actor middleware.Actor, limit, offset int) ([]repository.CatalogueRequest, int64, error)
func (s *CatalogueService) ListRequestQueue(ctx context.Context, actor middleware.Actor, filter repository.CatalogueRequestFilter) ([]repository.CatalogueRequest, int64, error)
func (s *CatalogueService) ReviewRequest(ctx context.Context, actor middleware.Actor, requestID uuid.UUID, input ReviewCatalogueRequestInput) (repository.CatalogueRequest, error)
```

Internal helpers:
```go
func sanitizeSearchQuery(q string) string
func clampLimitOffset(limit, offset int) (int, int)
func isValidCatalogueKind(kind string) bool
func isValidCatalogueStatus(status string) bool
func validateCreateCatalogueRequest(input *CreateCatalogueRequestInput) error
func validateReviewCatalogueRequest(actor middleware.Actor, requestID uuid.UUID, input *ReviewCatalogueRequestInput) error
```

## Connections to Other Files
- Satisfies `CatalogueServicer` declared in `services/identity-catalogue/internal/service/catalogue.go`.
- Consumes `repository.CatalogueRepository` and DTOs from `services/identity-catalogue/internal/repository/catalogue_repo.go`.
- Uses `middleware.Actor` (`IsActiveStudent`, `HasRole`) from `services/pkg/middleware/auth.go`.
- Uses `*db.AppError` from `services/pkg/db/postgres.go`.
- Consumed by `services/identity-catalogue/internal/handler/catalogue.go` and `services/identity-catalogue/internal/handler/auth_hook.go` (via `AuthDomainChecker`).
- Constructed in `services/identity-catalogue/cmd/server/main.go`.
- Complements `services/identity-catalogue/internal/service/admin_service.go`, which owns administrator catalogue CRUD, offering merges, and atomic `audit_log` writes.

## Endpoints / Logic Owned
*(Service layer — exposes no HTTP routes directly; backs `/api/v1/auth/allowed-domains`, `/internal/auth/hooks/before-user-created`, `/api/v1/catalogue/*`, `/api/v1/me/catalogue-requests`, and `/api/v1/catalogue/requests/*`.)*

- **Pre-Auth Registration Domain Verification (`IsAllowedRegistrationEmail`, `ListAllowedDomains`, `AUTH1`)**:
  - `IsAllowedRegistrationEmail`: trims and lowercases `email`, verifies non-empty local/domain parts (returning `false, nil` on malformed addresses without hitting DB), and calls `s.repo.IsAllowedRegistrationEmail(ctx, normalizedEmail)` (`app_private.is_allowed_registration_email`). Runs pre-profile (no `IsActiveStudent` check).
  - `ListAllowedDomains`: returns active domain strings only (`school_id` omitted) for `/register` UX hints; guarantees non-nil `[]string{}`.
- **Catalogue Browsing (`ListCampuses`, `ListSchools`, `ListProgrammes`, `ListCourses`, `GetCourse`, `ListInstructors`, `ListTerms`, `ListResourceTypes`, `ListOfferings`, `ListTags`)**:
  - `handler/catalogue.go` gates `include_inactive=true` on `actor.HasRole("administrator")`, passing `includeInactive = false` for non-administrators (`academic-catalogue.md`).
  - `ListCourses` and `ListInstructors`: `sanitizeSearchQuery` trims `filter.Query` and caps at `120` runes; `clampLimitOffset` normalizes `Limit <= 0 -> 20`, `Limit > 100 -> 100`, `Offset < 0 -> 0`.
  - `ListOfferings`: normalizes `Limit`/`Offset` (`[1, 100]`, default `20`), preserves `NULL` `term_id`/`instructor_id` (`"Not sure"` offerings per `CAT3`).
  - `GetCourse`: validates `courseID != uuid.Nil` (`400`/`422`), then returns `CourseDetail` with aliases and linked programmes (`programme_courses`, no semester grouping per `CAT2`).
  - All list methods guarantee non-nil slices (`[]T{}`) on zero rows.
- **Two-Stage Catalogue Requests (`CreateRequest`, `ListMyRequests`, `ListRequestQueue`, `ReviewRequest`, `CAT5`, `UPL6`, `MOD1-2`, `20261125001100`)**:
  - `CreateRequest`:
    - Enforces `actor.IsActiveStudent()` (`403 forbidden`) and `actor.ProgrammeID != nil && *actor.ProgrammeID != uuid.Nil` (`403 profile_incomplete` — required by `catalogue_requests.programme_id`).
    - If `input.ResourceID != nil && *input.ResourceID == uuid.Nil`: returns `422 validation_error`.
    - Validates `Kind` in `{"course", "instructor", "term", "resource_type"}`.
    - Trims `ProposedName`; requires `2 <= utf8.RuneCountInString(ProposedName) <= 200` (`422 validation_error`).
    - Trims optional `ProposedCode`: if `Kind == "course"`, allows `nil` or `1..40` runes (empty -> `nil`); if `Kind != "course"`, clears `ProposedCode` to `nil`.
    - Trims optional `Details`: allows `nil` or `1..1000` runes (empty -> `nil`).
    - Calls `s.repo.CreateCatalogueRequest` (using `app_private.request_contribution_option` when `ResourceID != nil`, or direct `INSERT` when standalone).
  - `ListMyRequests`:
    - Enforces `actor.IsActiveStudent()`, clamps `limit`/`offset` (`[1, 100]`, default `20`), and returns non-nil `[]repository.CatalogueRequest{}`.
  - `ListRequestQueue`:
    - Enforces `actor.IsActiveStudent()` and `isAdmin := actor.HasRole("administrator")` / `isMod := actor.HasRole("moderator")`; rejects with `403 forbidden` if neither role is held.
    - Validates optional `filter.Status` (`pending_moderator | pending_admin | approved | rejected`) and `filter.Kind` (`course | instructor | term | resource_type`), clamps `Limit`/`Offset`, and passes `isAdmin` to `s.repo.ListCatalogueRequestQueue` (non-admin moderators see strictly `pending_moderator` items within `moderator_scopes.programme_id`, oldest first per `MOD2`).
  - `ReviewRequest`:
    - Enforces `actor.IsActiveStudent()` (`403`) and `requestID != uuid.Nil` (`422`).
    - Validates `Decision` in `{"pending_admin", "approved", "rejected"}` and trims `Reason` (`<= 1000` runes):
      - `"pending_admin"`: requires `actor.HasRole("moderator")` (`403 forbidden`); clears `ResolvedID` to `nil`.
      - `"approved"`: requires `actor.HasRole("administrator")` (`403 forbidden`) AND `input.ResolvedID != nil && *input.ResolvedID != uuid.Nil` (`422 validation_error`, matching `catalogue_requests_resolution_check`).
      - `"rejected"`: requires `actor.HasRole("moderator") || actor.HasRole("administrator")` (`403 forbidden`) AND `utf8.RuneCountInString(Reason) >= 1` (`422 validation_error`, matching `catalogue_requests_decline_reason_check`).
    - Calls `s.repo.ReviewCatalogueRequest` (which invokes `app_private.review_catalogue_request`, enforcing programme scope, state transition, `reviewed_by`/`reviewed_at`/`review_reason`, and atomic `audit_log` entry).

## DB Tables & Columns Touched
Delegates all SQL to `repository.CatalogueRepository` (`services/identity-catalogue/internal/repository/catalogue_repo.go`):
- `public.allowed_email_domains` (`domain`, `is_active`)
- `public.campuses`, `public.schools`, `public.programmes`, `public.courses`, `public.programme_courses`, `public.course_aliases`, `public.instructors`, `public.instructor_schools`, `public.terms`, `public.resource_types`, `public.course_offerings`, `public.tags`
- `public.catalogue_requests` (`id`, `resource_id`, `requester_id`, `programme_id`, `kind`, `proposed_name`, `proposed_code`, `details`, `status`, `resolved_course_id`, `resolved_instructor_id`, `resolved_term_id`, `resolved_resource_type_id`, `reviewed_by`, `reviewed_at`, `review_reason`, `created_at`)
- `public.moderator_scopes` (`user_id`, `programme_id`), `public.audit_log`
- SQL functions: `app_private.is_allowed_registration_email(text)`, `app_private.request_contribution_option(uuid, uuid, text, text, text)`, `app_private.review_catalogue_request(uuid, uuid, text, text, uuid)`.

## Error Handling
- Input validation failures return `*db.AppError` (`422`, `Code: "validation_error"`).
- Inactive/incomplete students or role mismatches (`student` calling `ListRequestQueue`, non-admin calling `approved`, non-moderator calling `pending_admin`) return `*db.AppError` (`403`, `Code: "forbidden"`).
- Repository `*db.AppError` values (`403`, `404`, `409`, `422`, `503`) propagate untouched to handlers.

## Config / Env Vars
- None directly; `logger` defaults to `slog.Default()` when `nil`.

## Test Notes
- Pure unit tests (`catalogue_service_test.go`) with mock `CatalogueRepository`:
  - `IsAllowedRegistrationEmail` normalizes `"  Student@SEECS.EDU.PK  "`, short-circuits invalid email syntax without calling `repo`, and runs without requiring `IsActiveStudent`.
  - `CreateRequest` rejects invalid `kind`, `proposed_name` `< 2` or `> 200` runes, `uuid.Nil` `resource_id`, and non-active actors (`403`), and clears `proposed_code` when `kind != "course"`.
  - `ReviewRequest` rejects `"approved"` without `resolved_id` (`422`), rejects `"approved"` by a non-admin moderator (`403`), rejects `"pending_admin"` by a non-moderator (`403`), and rejects `"rejected"` with empty `reason` (`422`).
  - `ListRequestQueue` rejects plain students (`403`), passes `isAdmin = false` for moderator-only actors and `isAdmin = true` for administrators, and clamps pagination bounds.
