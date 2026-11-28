# `services/identity-catalogue/internal/service/admin_service.go`

## Purpose

Implements administrator authorization defense-in-depth, input normalization and constraint validation, self-lockout prevention, Redis actor-cache invalidation, and orchestration for all privileged administrative operations in `identity-catalogue` (`ADM1`–`ADM5`, `AUTH1`, `CAT1`–`CAT6`, `MOD1`, `PROF5`, `SEC6`, `SEC7`, `supabase/migrations/20261125000100`–`20261125001200`). Sits between `services/identity-catalogue/internal/handler/admin.go` and `services/identity-catalogue/internal/repository/admin_repo.go`.

**Architectural & Contradiction Reconciliation**:
- **Canonical admin governance owner (`blueprint/CHECKLIST.md`, `services/identity-catalogue/internal/service/catalogue.go`)**: Owns all administrator catalogue CRUD, link/alias mutations, unknown-offering merges, allowed-domain/tag management, role & moderator-scope governance, suspensions, support-request review, audit log reads, and platform stats.
- **Immediate Redis actor-cache invalidation (`services/pkg/middleware/auth.go`)**: Invalidates `auth:actor:{targetUserID}` not only on `GrantUserRole`, `RevokeUserRole`, `ReplaceModeratorScopes`, `SuspendUser`, and `UnsuspendUser`, but also on `ReviewSupportRequest` when approving a `batch_correction` (looking up `(userID, category)` via `s.repo.GetSupportRequestTarget`) so updated `Actor.AdmissionYear` takes effect immediately.
- **Exact migration constraint parity**: Enforces `tags.name` `1..60` runes (`20261125000300`), `campuses.code` / `schools.abbreviation` regex (`20261125000100`), `courses.code` regex (`20261125000100`), `allowed_email_domains.domain` format & `<= 253` chars (`20261125000100`), `terms.season` & `year` (`20261125000100`), and mandatory `reason` on every mutating admin action (`ADM4`, `PROJECT_CONTEXT.md`).

---

## Imports

```go
import (
	"context"
	"log/slog"
	"net/http"
	"regexp"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/google/uuid"
	"github.com/redis/go-redis/v9"
	"github.com/nustverse/nustverse/services/identity-catalogue/internal/repository"
	"github.com/nustverse/nustverse/services/pkg/db"
	"github.com/nustverse/nustverse/services/pkg/middleware"
)
```

---

## Exports

```go
package service

type CreateCampusInput struct {
	Code     string  `json:"code"`
	Name     string  `json:"name"`
	City     string  `json:"city"`
	Location *string `json:"location,omitempty"`
	Reason   string  `json:"reason"`
}

type UpdateCampusInput struct {
	Name     *string `json:"name,omitempty"`
	City     *string `json:"city,omitempty"`
	Location *string `json:"location,omitempty"`
	IsActive *bool   `json:"is_active,omitempty"`
	Reason   string  `json:"reason"`
}

type CreateSchoolInput struct {
	CampusID     uuid.UUID `json:"campus_id"`
	Name         string    `json:"name"`
	Abbreviation string    `json:"abbreviation"`
	Reason       string    `json:"reason"`
}

type UpdateSchoolInput struct {
	Name         *string `json:"name,omitempty"`
	Abbreviation *string `json:"abbreviation,omitempty"`
	IsActive     *bool   `json:"is_active,omitempty"`
	Reason       string  `json:"reason"`
}

type CreateProgrammeInput struct {
	SchoolID      uuid.UUID `json:"school_id"`
	Name          string    `json:"name"`
	DurationYears int16     `json:"duration_years"`
	Reason        string    `json:"reason"`
}

type UpdateProgrammeInput struct {
	Name          *string `json:"name,omitempty"`
	DurationYears *int16  `json:"duration_years,omitempty"`
	IsActive      *bool   `json:"is_active,omitempty"`
	Reason        string  `json:"reason"`
}

type CreateCourseInput struct {
	SchoolID uuid.UUID `json:"school_id"`
	Code     string    `json:"code"`
	Title    string    `json:"title"`
	Reason   string    `json:"reason"`
}

type UpdateCourseInput struct {
	Code     *string `json:"code,omitempty"`
	Title    *string `json:"title,omitempty"`
	IsActive *bool   `json:"is_active,omitempty"`
	Reason   string  `json:"reason"`
}

type CreateInstructorInput struct {
	Name        string      `json:"name"`
	Description *string     `json:"description,omitempty"`
	SchoolIDs   []uuid.UUID `json:"school_ids"`
	Reason      string      `json:"reason"`
}

type UpdateInstructorInput struct {
	Name        *string `json:"name,omitempty"`
	Description *string `json:"description,omitempty"`
	IsActive    *bool   `json:"is_active,omitempty"`
	Reason      string  `json:"reason"`
}

type CreateTermInput struct {
	Season string `json:"season"` // "Spring" | "Summer" | "Fall" | "Winter"
	Year   int16  `json:"year"`
	Reason string `json:"reason"`
}

type CreateOfferingInput struct {
	CourseID     uuid.UUID  `json:"course_id"`
	TermID       *uuid.UUID `json:"term_id,omitempty"`
	InstructorID *uuid.UUID `json:"instructor_id,omitempty"`
	Reason       string     `json:"reason"`
}

type MergeOfferingsInput struct {
	SourceOfferingID uuid.UUID `json:"source_offering_id"`
	TargetOfferingID uuid.UUID `json:"target_offering_id"`
	Reason           string    `json:"reason"`
}

type CreateResourceTypeInput struct {
	Name        string  `json:"name"`
	Description *string `json:"description,omitempty"`
	Reason      string  `json:"reason"`
}

type UpdateResourceTypeInput struct {
	Name        *string `json:"name,omitempty"`
	Description *string `json:"description,omitempty"`
	IsActive    *bool   `json:"is_active,omitempty"`
	Reason      string  `json:"reason"`
}

type CreateAllowedDomainInput struct {
	Domain   string     `json:"domain"`
	SchoolID *uuid.UUID `json:"school_id,omitempty"`
	Reason   string     `json:"reason"`
}

type UpdateAllowedDomainInput struct {
	SchoolID    *uuid.UUID `json:"school_id,omitempty"`
	ClearSchool bool       `json:"clear_school,omitempty"`
	IsActive    *bool      `json:"is_active,omitempty"`
	Reason      string     `json:"reason"`
}

type CreateTagInput struct {
	Name   string `json:"name"`
	Reason string `json:"reason"`
}

type UpdateTagInput struct {
	Name     *string `json:"name,omitempty"`
	IsActive *bool   `json:"is_active,omitempty"`
	Reason   string  `json:"reason"`
}

type ReviewSupportRequestInput struct {
	Approve bool   `json:"approve"`
	Reason  string `json:"reason"`
}

type AdminService struct {
	repo   repository.AdminRepository
	rdb    *redis.Client
	logger *slog.Logger
}

func NewAdminService(repo repository.AdminRepository, rdb *redis.Client, logger *slog.Logger) *AdminService

func (s *AdminService) CreateCampus(ctx context.Context, actor middleware.Actor, in CreateCampusInput) (repository.Campus, error)
func (s *AdminService) UpdateCampus(ctx context.Context, actor middleware.Actor, id uuid.UUID, in UpdateCampusInput) (repository.Campus, error)
func (s *AdminService) CreateSchool(ctx context.Context, actor middleware.Actor, in CreateSchoolInput) (repository.School, error)
func (s *AdminService) UpdateSchool(ctx context.Context, actor middleware.Actor, id uuid.UUID, in UpdateSchoolInput) (repository.School, error)
func (s *AdminService) CreateProgramme(ctx context.Context, actor middleware.Actor, in CreateProgrammeInput) (repository.Programme, error)
func (s *AdminService) UpdateProgramme(ctx context.Context, actor middleware.Actor, id uuid.UUID, in UpdateProgrammeInput) (repository.Programme, error)
func (s *AdminService) CreateCourse(ctx context.Context, actor middleware.Actor, in CreateCourseInput) (repository.Course, error)
func (s *AdminService) UpdateCourse(ctx context.Context, actor middleware.Actor, id uuid.UUID, in UpdateCourseInput) (repository.Course, error)
func (s *AdminService) LinkCourseProgramme(ctx context.Context, actor middleware.Actor, courseID, programmeID uuid.UUID, reason string) error
func (s *AdminService) UnlinkCourseProgramme(ctx context.Context, actor middleware.Actor, courseID, programmeID uuid.UUID, reason string) error
func (s *AdminService) AddCourseAlias(ctx context.Context, actor middleware.Actor, courseID uuid.UUID, alias, reason string) (repository.CourseAlias, error)
func (s *AdminService) DeleteCourseAlias(ctx context.Context, actor middleware.Actor, courseID, aliasID uuid.UUID, reason string) error
func (s *AdminService) CreateInstructor(ctx context.Context, actor middleware.Actor, in CreateInstructorInput) (repository.Instructor, error)
func (s *AdminService) UpdateInstructor(ctx context.Context, actor middleware.Actor, id uuid.UUID, in UpdateInstructorInput) (repository.Instructor, error)
func (s *AdminService) LinkInstructorSchool(ctx context.Context, actor middleware.Actor, instructorID, schoolID uuid.UUID, reason string) error
func (s *AdminService) UnlinkInstructorSchool(ctx context.Context, actor middleware.Actor, instructorID, schoolID uuid.UUID, reason string) error
func (s *AdminService) CreateTerm(ctx context.Context, actor middleware.Actor, in CreateTermInput) (repository.Term, error)
func (s *AdminService) CreateOffering(ctx context.Context, actor middleware.Actor, in CreateOfferingInput) (repository.CourseOffering, error)
func (s *AdminService) MergeOfferings(ctx context.Context, actor middleware.Actor, in MergeOfferingsInput) (int64, error)
func (s *AdminService) CreateResourceType(ctx context.Context, actor middleware.Actor, in CreateResourceTypeInput) (repository.ResourceType, error)
func (s *AdminService) UpdateResourceType(ctx context.Context, actor middleware.Actor, id uuid.UUID, in UpdateResourceTypeInput) (repository.ResourceType, error)
func (s *AdminService) ListAllowedDomains(ctx context.Context, actor middleware.Actor) ([]repository.AllowedEmailDomain, error)
func (s *AdminService) CreateAllowedDomain(ctx context.Context, actor middleware.Actor, in CreateAllowedDomainInput) (repository.AllowedEmailDomain, error)
func (s *AdminService) UpdateAllowedDomain(ctx context.Context, actor middleware.Actor, id uuid.UUID, in UpdateAllowedDomainInput) (repository.AllowedEmailDomain, error)
func (s *AdminService) CreateTag(ctx context.Context, actor middleware.Actor, in CreateTagInput) (repository.Tag, error)
func (s *AdminService) UpdateTag(ctx context.Context, actor middleware.Actor, id uuid.UUID, in UpdateTagInput) (repository.Tag, error)
func (s *AdminService) ListUsers(ctx context.Context, actor middleware.Actor, filter repository.AdminUserFilter) ([]repository.AdminUserSummary, int64, error)
func (s *AdminService) GrantUserRole(ctx context.Context, actor middleware.Actor, targetUserID uuid.UUID, roleCode, reason string) error
func (s *AdminService) RevokeUserRole(ctx context.Context, actor middleware.Actor, targetUserID uuid.UUID, roleCode, reason string) error
func (s *AdminService) ReplaceModeratorScopes(ctx context.Context, actor middleware.Actor, targetUserID uuid.UUID, scopes []repository.ModeratorScopeInput, reason string) error
func (s *AdminService) SuspendUser(ctx context.Context, actor middleware.Actor, targetUserID uuid.UUID, reason string) error
func (s *AdminService) UnsuspendUser(ctx context.Context, actor middleware.Actor, targetUserID uuid.UUID, reason string) error
func (s *AdminService) ListSupportRequests(ctx context.Context, actor middleware.Actor, filter repository.SupportRequestFilter) ([]repository.SupportRequestAdminView, int64, error)
func (s *AdminService) ReviewSupportRequest(ctx context.Context, actor middleware.Actor, requestID uuid.UUID, in ReviewSupportRequestInput) error
func (s *AdminService) ListAuditLogs(ctx context.Context, actor middleware.Actor, filter repository.AuditLogFilter) ([]repository.AuditLogEntry, int64, error)
func (s *AdminService) GetAdminStats(ctx context.Context, actor middleware.Actor) (repository.AdminStats, error)
```

Internal helpers:
```go
func requireAdmin(actor middleware.Actor) error
func validateReason(reason string) (string, error)
func trimRequired(val, field string, minRunes, maxRunes int) (string, error)
func trimOptional(val *string, maxRunes int) (*string, error)
func validateCodeIdentifier(val string) bool
func validateCourseCode(val string) bool
func validateDomain(val string) bool
func clampAdminPagination(limit, offset, maxLimit int) (int, int)
func (s *AdminService) invalidateActor(ctx context.Context, userID uuid.UUID)
```

---

## Connections to Other Files

| File | Relationship |
|---|---|
| `services/identity-catalogue/internal/handler/admin.go` | Implements `handler.AdminServicer`; receives validated HTTP payloads and `middleware.Actor` |
| `services/identity-catalogue/internal/repository/admin_repo.go` | Consumes `repository.AdminRepository`, `*Params`, and DTOs (`AllowedEmailDomain`, `AdminUserSummary`, `SupportRequestAdminView`, `AuditLogEntry`, `AdminStats`, etc.) |
| `services/identity-catalogue/internal/repository/catalogue_repo.go` | Consumes shared catalogue structs (`Campus`, `School`, `Programme`, `Course`, `CourseAlias`, `Instructor`, `Term`, `CourseOffering`, `ResourceType`, `Tag`) |
| `services/pkg/middleware/auth.go` | Calls `actor.IsActiveStudent()`, `actor.HasRole("administrator")`, and `middleware.InvalidateActorCache` |
| `services/pkg/db/postgres.go` | Returns `*db.AppError` validation/authorization/conflict errors |
| `services/identity-catalogue/cmd/server/main.go` | Instantiates `service.NewAdminService(adminRepo, rdb, logger)` |

---

## Endpoints / Logic Owned

*(Service layer — owns no HTTP routes directly; backs all `/api/v1/admin/*` endpoints mounted in `services/identity-catalogue/internal/router/router.go`.)*

- **Defense-in-Depth Admin Check (`requireAdmin`)**:
  - Every exported method verifies `actor.IsActiveStudent() && actor.HasRole("administrator")`, returning `*db.AppError{HTTPStatus: 403, Code: "forbidden"}` before opening any repository call.
- **Required Audit Reason (`validateReason`)**:
  - Every mutating method trims `reason` and requires `1 <= utf8.RuneCountInString(trimmed) <= 500` (`422 validation_error` otherwise), ensuring every admin write records a non-empty reason in `public.audit_log` (`ADM4`, `PROJECT_CONTEXT.md`).
- **Catalogue Validation (`ADM1`, `CAT1`–`CAT6`, `AUTH1`)**:
  - `CreateCampus` / `UpdateCampus`: normalizes `Code` via `strings.ToUpper(strings.TrimSpace(...))` matching `^[A-Z0-9]+(-[A-Z0-9]+)*$`; trims `Name` (`1..200`), `City` (`1..120`), and optional `Location` (`nil` if empty, `<= 255` runes).
  - `CreateSchool` / `UpdateSchool`: normalizes `Abbreviation` (`^[A-Z0-9]+(-[A-Z0-9]+)*$`); requires `CampusID != uuid.Nil` and trimmed `Name` (`1..200`).
  - `CreateProgramme` / `UpdateProgramme`: requires `SchoolID != uuid.Nil`, trimmed `Name` (`1..200`), and `1 <= DurationYears <= 10` (`duration_years > 0`).
  - `CreateCourse` / `UpdateCourse`: requires `SchoolID != uuid.Nil`, trimmed `Code` (`1..40` matching `^[A-Za-z0-9][A-Za-z0-9\s-]*$`), and trimmed `Title` (`1..200`). PostgreSQL generates `normalized_code`.
  - `LinkCourseProgramme` / `UnlinkCourseProgramme` / `DeleteCourseAlias` / `LinkInstructorSchool` / `UnlinkInstructorSchool`: reject `uuid.Nil` IDs (`422`), validate `reason`, and delegate to repo.
  - `AddCourseAlias`: trims `alias` (`1..200` runes) and rejects `courseID == uuid.Nil`.
  - `CreateInstructor` / `UpdateInstructor`: trims `Name` (`1..200`), optional `Description` (`nil` if empty, `<= 500` runes), rejects `uuid.Nil` entries inside `SchoolIDs`, and deduplicates `SchoolIDs`.
  - `CreateTerm`: validates `Season` in `{"Spring", "Summer", "Fall", "Winter"}` and `1900 <= Year <= int16(time.Now().UTC().Year()+5)`.
  - `CreateOffering`: requires `CourseID != uuid.Nil`; rejects `*TermID == uuid.Nil` or `*InstructorID == uuid.Nil` (`nil` means `"Not sure"` per `CAT3`).
  - `MergeOfferings`: rejects `SourceOfferingID == uuid.Nil`, `TargetOfferingID == uuid.Nil`, or `SourceOfferingID == TargetOfferingID` (`422`), then calls `s.repo.MergeOfferings`.
  - `CreateResourceType` / `UpdateResourceType`: trims `Name` (`1..100`) and optional `Description` (`nil` if empty, `<= 500` runes).
  - `CreateAllowedDomain` / `UpdateAllowedDomain`: trims and lowercases `Domain`, enforces `length <= 253` and hostname regex `^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$` (exact match to `20261125000100`), rejects `*SchoolID == uuid.Nil`, and rejects `SchoolID != nil && ClearSchool == true` (`422`).
  - `CreateTag` / `UpdateTag`: trims `Name` and enforces `1 <= utf8.RuneCountInString(trimmed) <= 60` (exact match to `tags` `CHECK` constraint in `20261125000300`).
  - All `Update*` methods reject payloads where `id == uuid.Nil` or every mutable field is `nil` / unset (`422 validation_error`).
- **Users, Roles, Moderator Scopes & Suspensions (`ADM2`, `MOD1`)**:
  - `GrantUserRole` / `RevokeUserRole`: restricts `roleCode` to `{"moderator", "administrator"}` (rejects unknown roles and prevents adding/removing base `"student"` role with `422`); `RevokeUserRole` rejects `targetUserID == actor.UserID` (`409 conflict`, `"Cannot revoke your own administrator role"`). Invalidates `auth:actor:{targetUserID}` in Redis on success.
  - `ReplaceModeratorScopes`: rejects `targetUserID == uuid.Nil` and any scope with `ProgrammeID == uuid.Nil` or `AdmissionYear < 1900 || AdmissionYear > currentYear + 1` (`422`), deduplicates `(ProgrammeID, AdmissionYear)` pairs, delegates to `s.repo.ReplaceModeratorScopes`, and invalidates `auth:actor:{targetUserID}`.
  - `SuspendUser` / `UnsuspendUser`: `SuspendUser` forbids `targetUserID == actor.UserID` (`409 conflict`, `"Cannot suspend your own administrator account"`), validates `reason`, updates `profiles`, and calls `s.invalidateActor(ctx, targetUserID)` so active JWTs fail immediately (`403 account_suspended`).
- **Support Requests, Audit Logs & Stats (`PROF5`, `ADM4`, `ADM5`)**:
  - `ListUsers`: validates optional `filter.Role` (`student|moderator|administrator`), trims `filter.Query` (`<= 120` runes), clamps `Limit`/`Offset` (`default 20, max 100`).
  - `ListSupportRequests`: validates optional `Status` (`pending|approved|rejected`) and `Category` (`batch_correction|account_issue|feedback|other`), clamps `Limit`/`Offset` (`default 20, max 50`).
  - `ReviewSupportRequest`: validates `requestID != uuid.Nil` and `reason` (`1..500` runes on both approve and reject per `20261125001200`), optionally reads `(targetUserID, category)` via `s.repo.GetSupportRequestTarget` before/after review, calls `s.repo.ReviewSupportRequest`, and if `in.Approve && category == "batch_correction"` calls `s.invalidateActor(ctx, targetUserID)`.
  - `ListAuditLogs`: trims optional `EntityType`/`Action` (`nil` if empty), clamps `Limit`/`Offset` (`default 20, max 100`).
  - `GetAdminStats`: delegates to `s.repo.GetAdminStats` and normalizes `nil` `TopNoResultSearches` to `[]repository.NoResultSearchStat{}`.

---

## DB Tables & Columns Touched

- Delegates all SQL and transactional `public.audit_log` writes to `AdminRepository` (`services/identity-catalogue/internal/repository/admin_repo.go`): `public.campuses`, `public.schools`, `public.programmes`, `public.courses`, `public.programme_courses`, `public.course_aliases`, `public.instructors`, `public.instructor_schools`, `public.terms`, `public.course_offerings`, `public.resource_types`, `public.allowed_email_domains`, `public.tags`, `public.profiles`, `public.user_roles`, `public.moderator_scopes`, `public.support_requests`, `public.audit_log`, `public.search_no_results`, `public.resources`, `public.catalogue_requests`, `auth.users`, and `app_private.review_support_request`.
- Deletes Redis key `auth:actor:{targetUserID}` via `middleware.InvalidateActorCache`.

---

## Error Handling

- Validation failures return `*db.AppError` (`422 validation_error`) prior to opening database transactions.
- Authorization failures (`!actor.IsActiveStudent() || !actor.HasRole("administrator")`) return `403 forbidden`.
- Self-lockout attempts (`RevokeUserRole` / `SuspendUser` on `actor.UserID`) return `409 conflict`.
- Repository errors (`404`, `409`, `422`, `503`) propagate unchanged.
- Redis `InvalidateActorCache` errors log `s.logger.Warn` (`user_id`, `error`) without rolling back committed database changes (`StatusCacheTTL` expires within `15s`).

---

## Config / Env Vars

- None directly; receives `*redis.Client` (`REDIS_ADDR`, `STATUS_CACHE_TTL`) and defaults `logger` to `slog.Default()` when `nil`.

---

## Test Notes

- Pure unit tests (`admin_service_test.go`) with mock `AdminRepository` and `miniredis`:
  - Non-admin or suspended actor receives `403 forbidden` on every method before `repo` is invoked.
  - `CreateCampus` rejects invalid `code` or blank `reason` (`422`), and normalizes `" h-12 "` -> `"H-12"`.
  - `CreateTag` rejects `name` > 60 runes (`422`).
  - `CreateAllowedDomain` rejects `"@seecs.edu.pk"` and `"localhost"`, and normalizes `"  SEECS.EDU.PK "` -> `"seecs.edu.pk"`.
  - `UpdateAllowedDomain` rejects `SchoolID != nil && ClearSchool == true` (`422`) and empty no-op updates (`422`).
  - `RevokeUserRole` and `SuspendUser` reject `targetUserID == actor.UserID` (`409`); `GrantUserRole` rejects `"student"` and `"superadmin"` (`422`).
  - `MergeOfferings` rejects `SourceOfferingID == TargetOfferingID` (`422`).
  - `ReviewSupportRequest` rejects blank `reason` (`422`) on both `Approve: true` and `Approve: false`, and invalidates `auth:actor:{targetUserID}` when approving `batch_correction`.
  - `SuspendUser`, `GrantUserRole`, `RevokeUserRole`, and `ReplaceModeratorScopes` delete `auth:actor:{targetUserID}` from Redis.
