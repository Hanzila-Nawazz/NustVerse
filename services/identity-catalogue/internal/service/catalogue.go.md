# `services/identity-catalogue/internal/service/catalogue.go`

## Purpose
Business validation, actor-scope enforcement, and orchestration for academic catalogue browsing, allowed registration domain verification (`AUTH1`), and the two-stage student -> moderator -> administrator catalogue request workflow (`CAT1-6`, `SRCH1-2`, `UPL1`, `UPL6`, `MOD1-2`, `ADM1`, `ADM4`, `20261125000100`, `20261125000400`, `20261125000800`, `20261125001100`).

**Architectural & Contradiction Reconciliation**:
- **Consolidation with `catalogue_service.go` and `admin_service.go` (`blueprint/CHECKLIST.md`, `cmd/server/main.go.md`)**:
  - In the canonical `services/identity-catalogue` layout, student catalogue reads, allowed-domain checks, and two-stage catalogue requests live in `services/identity-catalogue/internal/service/catalogue_service.go` (`*CatalogueService`), while administrator catalogue CRUD, link/alias mutations, offering merges, domain/tag management, and atomic `audit_log` writes live in `services/identity-catalogue/internal/service/admin_service.go` (`*AdminService`).
  - If `services/identity-catalogue/internal/service/catalogue.go` is retained as the interface/wrapper module in `package service`, it **must** match the exact `CatalogueServicer` contract, `middleware.Actor`, `repository.*` DTOs, and canonical `"administrator"` / `"moderator"` role codes below without colliding with `catalogue_service.go`.
- **Fixes 6 contradictions from the earlier thin stub**:
  1. **Canonical role code (`"administrator"`, NOT `"Admin"`)**: Earlier stub checked `profileRepo.HasRole(actorID, "Admin")`. PostgreSQL `public.roles.code` (`20261125000200`) defines `'student'`, `'moderator'`, and `'administrator'`. Services enforce `actor.IsActiveStudent() && actor.HasRole("administrator")` (via `middleware.Actor` loaded once by `Authenticate`) rather than querying `profileRepo.HasRole` on every call.
  2. **Adds pre-auth `AUTH1` methods (`IsAllowedRegistrationEmail`, `ListAllowedDomains`)**: Registration domain checks (`POST /internal/auth/hooks/before-user-created`) and `/register` UX hints (`GET /api/v1/auth/allowed-domains`) execute **before** a student has a profile and must **not** call `IsProfileComplete`.
  3. **Adds full `CAT5` / `20261125001100` catalogue request workflow**: Earlier stub omitted `CreateRequest`, `ListMyRequests`, `ListRequestQueue`, and `ReviewRequest` covering `'course'`, `'instructor'`, `'term'`, and `'resource_type'` requests (including draft `resource_id` links, moderator `pending_moderator -> pending_admin | rejected`, admin `pending_admin -> approved | rejected` with `resolved_id`, and required rejection `reason`).
  4. **Fixes `ListOfferings`, `ListCourses`, `ListInstructors`, and `ListTags` filters & active-only rules**: Uses filter structs (`repository.CourseFilter`, `InstructorFilter`, `OfferingFilter`), enforces `includeInactive = false` for non-administrators (`academic-catalogue.md`), and preserves `NULL` `term_id`/`instructor_id` for `"Not sure"` offerings (`CAT3`).
  5. **Fixes incomplete `Admin*` catalogue surface (`academic-catalogue.md`, `ADM4`)**: Earlier stub omitted instructors (`AdminCreateInstructor`), programme-course and instructor-school links, course aliases, tag/domain management, and **unknown-offering merge** (`AdminMergeOfferings` — when correcting a `"Not sure"` offering collides with an existing `(course_id, term_id, instructor_id)` row, affected `resources` must be reassigned transactionally rather than creating a duplicate). All admin catalogue writes belong in `admin_service.go` and require a `reason` written atomically to `public.audit_log`.
  6. **Standardizes DTOs & errors**: Replaces `model.*` stubs and `Forbidden` string errors with `repository.*` DTOs and `*db.AppError` (`services/pkg/db/postgres.go`).

## Imports
- `context`
- `log/slog`
- `net/http`
- `strings`
- `github.com/google/uuid`
- `github.com/nustverse/nustverse/services/identity-catalogue/internal/repository`
- `github.com/nustverse/nustverse/services/pkg/db`
- `github.com/nustverse/nustverse/services/pkg/middleware`

## Exports
```go
package service

// CatalogueServicer defines the canonical catalogue browsing, domain-verification,
// and two-stage request contract implemented by CatalogueService in catalogue_service.go.
type CatalogueServicer interface {
	// Pre-auth / public registration hints (no complete-profile gate)
	IsAllowedRegistrationEmail(ctx context.Context, email string) (bool, error)
	ListAllowedDomains(ctx context.Context) ([]string, error)

	// Student / authenticated browsing (active-only for non-administrators)
	ListCampuses(ctx context.Context, includeInactive bool) ([]repository.Campus, error)
	ListSchools(ctx context.Context, campusID *uuid.UUID, includeInactive bool) ([]repository.School, error)
	ListProgrammes(ctx context.Context, schoolID *uuid.UUID, includeInactive bool) ([]repository.Programme, error)
	ListCourses(ctx context.Context, filter repository.CourseFilter) ([]repository.Course, int64, error)
	GetCourse(ctx context.Context, courseID uuid.UUID) (repository.CourseDetail, error)
	ListInstructors(ctx context.Context, filter repository.InstructorFilter) ([]repository.Instructor, int64, error)
	ListTerms(ctx context.Context) ([]repository.Term, error)
	ListResourceTypes(ctx context.Context, includeInactive bool) ([]repository.ResourceType, error)
	ListOfferings(ctx context.Context, filter repository.OfferingFilter) ([]repository.CourseOffering, int64, error)
	ListTags(ctx context.Context, includeInactive bool) ([]repository.Tag, error)

	// Two-stage catalogue request workflow (CAT5, UPL6, MOD1-2, 20261125001100)
	CreateRequest(ctx context.Context, actor middleware.Actor, input CreateCatalogueRequestInput) (repository.CatalogueRequest, error)
	ListMyRequests(ctx context.Context, actor middleware.Actor, limit, offset int) ([]repository.CatalogueRequest, int64, error)
	ListRequestQueue(ctx context.Context, actor middleware.Actor, filter repository.CatalogueRequestFilter) ([]repository.CatalogueRequest, int64, error)
	ReviewRequest(ctx context.Context, actor middleware.Actor, requestID uuid.UUID, input ReviewCatalogueRequestInput) (repository.CatalogueRequest, error)
}
```
*(Concrete `CatalogueService`, `NewCatalogueService`, `CreateCatalogueRequestInput`, and `ReviewCatalogueRequestInput` are defined in `services/identity-catalogue/internal/service/catalogue_service.go`; admin CRUD/link/merge/domain/tag mutations live on `AdminService` in `services/identity-catalogue/internal/service/admin_service.go`.)*

## Connections to Other Files
- Canonical implementation: `services/identity-catalogue/internal/service/catalogue_service.go` (`CatalogueService`) and `services/identity-catalogue/internal/service/admin_service.go` (`AdminService` for admin catalogue writes + `audit_log`).
- Consumes `repository.CatalogueRepository` (`services/identity-catalogue/internal/repository/catalogue_repo.go`) and `repository.AdminRepository` (`admin_repo.go`).
- Consumed by `services/identity-catalogue/internal/handler/catalogue.go` (`CatalogueHandler`) and `services/identity-catalogue/internal/handler/auth_hook.go` (`AuthHookHandler`).
- Uses `middleware.Actor` (`services/pkg/middleware/auth.go`) and `*db.AppError` (`services/pkg/db/postgres.go`).
- Constructed in `services/identity-catalogue/cmd/server/main.go`.

## Endpoints / Logic Owned
*(Service layer — owns no HTTP routes directly; backs `/api/v1/auth/allowed-domains`, `/internal/auth/hooks/before-user-created`, `/api/v1/catalogue/*`, `/api/v1/me/catalogue-requests`, and `/api/v1/admin/catalogue*` via `AdminService`.)*
- **Pre-Auth Domain Verification (`AUTH1`)**:
  - `IsAllowedRegistrationEmail`: normalizes email (trim + lowercase), checks basic `local@domain` structure, and invokes `app_private.is_allowed_registration_email($1)`.
  - `ListAllowedDomains`: returns active domain hostnames only (`school_id` omitted).
- **Catalogue Browsing (`CAT1-4`, `CAT6`, `SRCH1-2`)**:
  - Trims and caps search query strings (`<= 120` chars); forces `includeInactive = false` unless caller is an administrator.
  - Shared courses (`programme_courses`, no `recommended_semester`) and cross-school/visiting instructors (`instructor_schools`) are returned cleanly via repository joins.
  - Normalized course code matching (`CS 330`, `CS-330`, `cs330` -> `CS330`) and `course_aliases` matching occur in `ListCourses`.
- **Two-Stage Catalogue Requests (`CAT5`, `UPL6`, `20261125001100`)**:
  - `CreateRequest`: requires `actor.IsActiveStudent()` and non-nil `actor.ProgrammeID`; validates `Kind` in `{"course", "instructor", "term", "resource_type"}`, `ProposedName` (`2..200` chars), optional `ProposedCode` (`<= 40` chars, course only), and optional `Details` (`<= 1000` chars). When `ResourceID != nil`, invokes `app_private.request_contribution_option` so drafts can store pending typed options.
  - `ListRequestQueue`: requires `moderator` or `administrator`; scopes non-admin moderators strictly to `pending_moderator` items in their assigned `moderator_scopes.programme_id` ordered oldest first (`MOD2`).
  - `ReviewRequest`: enforces `moderator` for `pending_admin`, `administrator` + non-nil `ResolvedID` for `approved`, and non-empty `Reason` (`1..1000` chars) for `rejected`, then delegates to `app_private.review_catalogue_request` which records `reviewed_by`, `reviewed_at`, `review_reason`, and `audit_log` atomically.

## DB Tables & Columns Touched
Delegated to `CatalogueRepository` (and `AdminRepository`):
- `public.allowed_email_domains`, `public.campuses`, `public.schools`, `public.programmes`, `public.courses`, `public.programme_courses`, `public.course_aliases`, `public.instructors`, `public.instructor_schools`, `public.terms`, `public.course_offerings`, `public.resource_types`, `public.tags`, `public.catalogue_requests`, `public.moderator_scopes`, `public.audit_log`.
- SQL functions: `app_private.is_allowed_registration_email(text)`, `app_private.request_contribution_option(uuid, uuid, text, text, text)`, `app_private.review_catalogue_request(uuid, uuid, text, text, uuid)`.

## Error Handling
- Invalid enum/input fields return `*db.AppError` (`422 validation_error`).
- Missing active student status or insufficient role (`moderator` vs `administrator`) returns `403 forbidden`.
- Duplicate open option requests on a draft (`catalogue_requests_open_choice_key`) or normalized course code collisions return `409 conflict`.

## Config / Env Vars
- None directly.

## Test Notes
- Unit tests (`catalogue_service_test.go`) with mock `CatalogueRepository`:
  - `IsAllowedRegistrationEmail` normalizes `"  User@SEECS.EDU.PK  "` before repository lookup and runs without requiring `actor.IsActiveStudent()`.
  - `CreateRequest` rejects invalid `kind`, blank `proposed_name`, or `!actor.IsActiveStudent()` (`403`).
  - `ReviewRequest` rejects `approved` without `resolved_id` (`422`), rejects `approved` by non-admin moderator (`403`), and rejects `rejected` with blank `reason` (`422`).
  - `ListRequestQueue` passes `isAdmin = false` for moderators and `403` for plain students.
