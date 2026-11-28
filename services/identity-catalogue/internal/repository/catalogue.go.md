# `services/identity-catalogue/internal/repository/catalogue.go`

## Purpose
PostgreSQL data-access contract and repository layer for the academic catalogue (`campuses`, `schools`, `programmes`, `courses`, `programme_courses`, `course_aliases`, `instructors`, `instructor_schools`, `terms`, `course_offerings`, `allowed_email_domains`, `resource_types`), resource `tags`, and the two-stage student-to-moderator-to-administrator `catalogue_requests` workflow (`AUTH1`, `CAT1-6`, `SRCH1-2`, `UPL1`, `UPL6`, `20261125000100`, `20261125000300`, `20261125000400`, `20261125000800`, `20261125001100`).

**Architectural & Contradiction Reconciliation**:
- **Consolidation with `catalogue_repo.go` and `admin_repo.go` (`blueprint/CHECKLIST.md`, `services/identity-catalogue/cmd/server/main.go.md`)**:
  - In the canonical `services/identity-catalogue` layout, student/moderator catalogue reads, allowed-domain verification, and `catalogue_requests` persistence live in `services/identity-catalogue/internal/repository/catalogue_repo.go` (`CatalogueRepository` / `*CatalogueRepo`), while administrator catalogue CRUD, link/alias mutations, offering merges, domain/tag management, and atomic `audit_log` writes live in `services/identity-catalogue/internal/repository/admin_repo.go` (`AdminRepository` / `*AdminRepo`).
  - If `services/identity-catalogue/internal/repository/catalogue.go` is retained in `package repository` (e.g., as the interface/contract file alongside `catalogue_repo.go`), it **must** match the exact `CatalogueRepository` signatures and DTOs below without duplicating struct definitions or routing admin writes outside `admin_repo.go`.
- **Fixes 6 contradictions from the earlier thin stub**:
  1. **Accurate table count (12 catalogue tables, not 10)**: Migration `20261125000100_create_academic_catalogue.sql` creates **12** tables (`campuses`, `schools`, `programmes`, `courses`, `programme_courses`, `course_aliases`, `instructors`, `instructor_schools`, `terms`, `course_offerings`, `allowed_email_domains`, `resource_types`), plus `tags` (`20261125000300`) and `catalogue_requests` (`20261125000400` + `20261125001100`).
  2. **Canonical role code (`"administrator"`, NOT `"Admin"`) & RBAC placement**: PostgreSQL `public.roles.code` (`20261125000200`) defines `'student'`, `'moderator'`, and `'administrator'`. Role enforcement happens in `middleware.RequireRole("administrator")` and `AdminService` / `CatalogueService`, not inside the repository.
  3. **Canonical filter-based read signatures & `includeInactive` flag (`academic-catalogue.md`)**: Replaces `ListCourses(ctx, programmeID)` / `ListSchools(ctx, campusID)` / `ListOfferings(ctx, courseID)` / `ListInstructors(ctx, schoolID)` with `ListSchools(ctx, campusID *uuid.UUID, includeInactive bool)`, `ListProgrammes(ctx, schoolID *uuid.UUID, includeInactive bool)`, `ListCourses(ctx, CourseFilter)` (supporting `SchoolID`, `ProgrammeID`, normalized code + title + `course_aliases` search, pagination), `GetCourse(ctx, courseID)`, `ListInstructors(ctx, InstructorFilter)`, `ListOfferings(ctx, OfferingFilter)` (preserving `NULL` `term_id`/`instructor_id` for `"Not sure"`), and `ListTags(ctx, includeInactive bool)`.
  4. **Adds `AUTH1` domain-check & `CAT5` / `20261125001100` catalogue request methods**: Adds `IsAllowedRegistrationEmail`, `ListActiveAllowedDomains`, `CreateCatalogueRequest` (supporting standalone and draft-linked `app_private.request_contribution_option` across `'course' | 'instructor' | 'term' | 'resource_type'`), `ListCatalogueRequestsByUser`, `ListCatalogueRequestQueue` (enforcing `moderator_scopes.programme_id` oldest-first for moderators), and `ReviewCatalogueRequest` (`app_private.review_catalogue_request`).
  5. **Moves admin writes + `audit_log` + offering merge to `admin_repo.go`**: Administrator mutations (`CreateCampus`, `UpdateCampus`, `CreateCourse`, `AddCourseAlias`, `MergeOfferings`, etc.) live in `services/identity-catalogue/internal/repository/admin_repo.go` so every admin write atomically records an `audit_log` entry with a required `reason` (`AGENTS.md`, `application-schema.md`).
  6. **Canonical `*db.Pool` and `db.MapPGError` (`services/pkg/db/postgres.go`)**: Replaces `errors.Conflict` references with `db.MapPGError` mapping SQLSTATE `23505` / `42501` / `23514` / `P0002` cleanly.

## Imports
- `context`
- `errors`
- `fmt`
- `net/http`
- `strings`
- `time`
- `github.com/google/uuid`
- `github.com/jackc/pgx/v5`
- `github.com/nustverse/nustverse/services/pkg/db`

## Exports
```go
package repository

// CatalogueRepository defines the canonical read, domain-verification, and two-stage
// catalogue-request contract implemented by *CatalogueRepo in catalogue_repo.go.
type CatalogueRepository interface {
	IsAllowedRegistrationEmail(ctx context.Context, email string) (bool, error)
	ListActiveAllowedDomains(ctx context.Context) ([]string, error)
	ListCampuses(ctx context.Context, includeInactive bool) ([]Campus, error)
	ListSchools(ctx context.Context, campusID *uuid.UUID, includeInactive bool) ([]School, error)
	ListProgrammes(ctx context.Context, schoolID *uuid.UUID, includeInactive bool) ([]Programme, error)
	ListCourses(ctx context.Context, filter CourseFilter) ([]Course, int64, error)
	GetCourse(ctx context.Context, courseID uuid.UUID) (CourseDetail, error)
	ListInstructors(ctx context.Context, filter InstructorFilter) ([]Instructor, int64, error)
	ListTerms(ctx context.Context) ([]Term, error)
	ListResourceTypes(ctx context.Context, includeInactive bool) ([]ResourceType, error)
	ListOfferings(ctx context.Context, filter OfferingFilter) ([]CourseOffering, int64, error)
	ListTags(ctx context.Context, includeInactive bool) ([]Tag, error)
	CreateCatalogueRequest(ctx context.Context, params CreateCatalogueRequestParams) (CatalogueRequest, error)
	ListCatalogueRequestsByUser(ctx context.Context, userID uuid.UUID, limit, offset int) ([]CatalogueRequest, int64, error)
	ListCatalogueRequestQueue(ctx context.Context, actorID uuid.UUID, isAdmin bool, filter CatalogueRequestFilter) ([]CatalogueRequest, int64, error)
	ReviewCatalogueRequest(ctx context.Context, params ReviewCatalogueRequestParams) (CatalogueRequest, error)
}
```
*(Concrete struct `CatalogueRepo`, constructor `NewCatalogueRepo(pool *db.Pool) *CatalogueRepo`, and DTOs `Campus`, `School`, `Programme`, `CourseAlias`, `Course`, `CourseDetail`, `Instructor`, `Term`, `ResourceType`, `CourseOffering`, `Tag`, `CatalogueRequest`, `CourseFilter`, `InstructorFilter`, `OfferingFilter`, `CatalogueRequestFilter`, `CreateCatalogueRequestParams`, `ReviewCatalogueRequestParams` are defined in `services/identity-catalogue/internal/repository/catalogue_repo.go`; admin CRUD/link/merge/domain/tag writes live in `services/identity-catalogue/internal/repository/admin_repo.go`.)*

## Connections to Other Files
- **Canonical implementation**: `services/identity-catalogue/internal/repository/catalogue_repo.go` (`*CatalogueRepo`).
- **Admin write companion**: `services/identity-catalogue/internal/repository/admin_repo.go` (`AdminRepository` / `*AdminRepo`).
- **Database layer**: `services/pkg/db/postgres.go` (`db.Pool`, `WithReadTx`, `WithTx`, `MapPGError`).
- **Consumed by**: `services/identity-catalogue/internal/service/catalogue_service.go` (and `catalogue.go`).
- **Constructed in**: `services/identity-catalogue/cmd/server/main.go`.
- **Wire parity**: `services/identity-catalogue/internal/model/catalogue.go` and `frontend/src/lib/api/types.ts`.

## Endpoints / Logic Owned
*(Repository layer — exposes no HTTP routes directly; backs `/api/v1/auth/allowed-domains`, `/internal/auth/hooks/before-user-created`, `/api/v1/catalogue/*`, `/api/v1/me/catalogue-requests`, and `/api/v1/catalogue/requests/*`.)*
- **Domain Verification (`AUTH1`)**:
  - `IsAllowedRegistrationEmail`: executes `SELECT app_private.is_allowed_registration_email($1)` inside `WithReadTx`.
  - `ListActiveAllowedDomains`: queries `public.allowed_email_domains WHERE is_active = true ORDER BY domain ASC`.
- **Catalogue Browsing (`CAT1-4`, `CAT6`, `SRCH1-2`)**:
  - `ListCampuses`, `ListSchools`, `ListProgrammes`, `ListResourceTypes`, `ListTags`: filter `is_active = true` unless `includeInactive == true`.
  - `ListCourses`: filters by optional `school_id`, `programme_id` (`EXISTS` on `programme_courses`), `is_active`, and `Query` (strips spaces/hyphens for `normalized_code` match + `title` + `course_aliases.alias` ILIKE match).
  - `GetCourse`: fetches course + school abbreviation + `course_aliases` + linked `programmes` via `programme_courses`.
  - `ListInstructors`: filters by optional `school_id` (`EXISTS` on `instructor_schools`) and `name ILIKE`, returning `school_ids`.
  - `ListTerms`: orders by `year DESC, CASE season WHEN 'Winter' THEN 4 WHEN 'Fall' THEN 3 WHEN 'Summer' THEN 2 ELSE 1 END DESC`.
  - `ListOfferings`: `LEFT JOIN`s `terms` and `instructors` so `"Not sure"` (`NULL` `term_id` or `instructor_id`) offerings return cleanly (`CAT3`).
- **Two-Stage Catalogue Requests (`CAT5`, `UPL6`, `MOD1-2`, `20261125001100`)**:
  - `CreateCatalogueRequest`: when `ResourceID != nil`, calls `app_private.request_contribution_option($1, $2, $3, $4, $5)` inside `WithTx` and persists optional `details`; otherwise inserts directly into `public.catalogue_requests` using the requester's `programme_id`.
  - `ListCatalogueRequestsByUser`: returns requester's requests ordered `created_at DESC, id DESC` including `review_reason` and `resolved_*_id`.
  - `ListCatalogueRequestQueue`: restricts non-admin moderators to `status = 'pending_moderator'` within their `moderator_scopes.programme_id` ordered oldest-first (`created_at ASC, id ASC`); admins default to `pending_admin`.
  - `ReviewCatalogueRequest`: executes `app_private.review_catalogue_request($1, $2, $3, $4, $5)` inside `WithTx`, updating `status`, `reviewed_by`, `reviewed_at`, `review_reason`, `resolved_*_id`, and inserting into `public.audit_log`.

## DB Tables & Columns Touched
- `public.campuses` (`id`, `code`, `name`, `city`, `location`, `is_active`, `created_at`)
- `public.schools` (`id`, `campus_id`, `name`, `abbreviation`, `is_active`, `created_at`)
- `public.programmes` (`id`, `school_id`, `name`, `duration_years`, `is_active`, `created_at`)
- `public.courses` (`id`, `school_id`, `code`, `normalized_code`, `title`, `is_active`, `created_at`)
- `public.programme_courses` (`programme_id`, `course_id`, `created_at`)
- `public.course_aliases` (`id`, `course_id`, `alias`, `created_at`)
- `public.instructors` (`id`, `name`, `description`, `is_active`, `created_at`)
- `public.instructor_schools` (`instructor_id`, `school_id`, `created_at`)
- `public.terms` (`id`, `season`, `year`, `created_at`)
- `public.course_offerings` (`id`, `course_id`, `term_id`, `instructor_id`, `created_at`)
- `public.allowed_email_domains` (`id`, `domain`, `school_id`, `is_active`, `created_at`)
- `public.resource_types` (`id`, `name`, `description`, `is_active`, `created_at`)
- `public.tags` (`id`, `name`, `is_active`, `created_at`)
- `public.catalogue_requests` (`id`, `resource_id`, `requester_id`, `programme_id`, `kind`, `proposed_name`, `proposed_code`, `details`, `status`, `resolved_course_id`, `resolved_instructor_id`, `resolved_term_id`, `resolved_resource_type_id`, `reviewed_by`, `reviewed_at`, `review_reason`, `created_at`)
- `public.moderator_scopes` (`user_id`, `programme_id`, `admission_year`), `public.profiles` (`id`, `programme_id`), `public.audit_log` (`actor_id`, `entity_type`, `entity_id`, `action`, `reason`)
- SQL functions: `app_private.is_allowed_registration_email(text)`, `app_private.request_contribution_option(uuid, uuid, text, text, text)`, `app_private.review_catalogue_request(uuid, uuid, text, text, uuid)`.

## Error Handling
- All PostgreSQL errors are translated via `db.MapPGError(err)`:
  - `pgx.ErrNoRows` / `P0002` -> `404 not_found`
  - `42501` (`"Verified complete profile required"`, `"Contribution owner required"`, `"Invalid catalogue review or reviewer"`) -> `403 forbidden`
  - `23505` (`catalogue_requests_open_choice_key`) -> `409 conflict`
  - `23514` (`catalogue_requests_decline_reason_check`, `catalogue_requests_resolution_check`) -> `422 validation_error`
  - `P0001` (`"A missing option must be requested from an editable draft"`) -> `409 conflict`.

## Config / Env Vars
- None directly; uses `*db.Pool` configured via `DATABASE_URL` and `DB_*` settings in `services/pkg/config/config.go`.

## Test Notes
- Integration tests against disposable PostgreSQL 17.12 (`supabase/migrations/20261125000100`–`20261125001200`):
  - `ListCourses` matches `CS 330`, `CS-330`, `cs330` via `normalized_code`, filters across shared `programme_courses` (without `recommended_semester`), and matches `course_aliases`.
  - `ListOfferings` preserves `NULL` `term_id`/`instructor_id` (`Not sure`) rows.
  - `CreateCatalogueRequest` with `ResourceID != nil` blocks non-owners (`403`) and duplicate open requests of the same `kind` (`409`).
  - `ListCatalogueRequestQueue` restricts moderators to `pending_moderator` items in their assigned `moderator_scopes.programme_id` ordered oldest-first.
  - `ReviewCatalogueRequest` rejects blank decline reasons (`422`) and records `reviewed_by`, `reviewed_at`, `review_reason`, and `audit_log` atomically.
