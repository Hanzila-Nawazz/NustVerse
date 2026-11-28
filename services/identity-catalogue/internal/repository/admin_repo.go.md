# `services/identity-catalogue/internal/repository/admin_repo.go`

## Purpose

Encapsulates all privileged administrator PostgreSQL 17.12 mutations and reporting queries in `identity-catalogue` (`ADM1`–`ADM5`, `AUTH1`, `MOD1`, `PROF5`, `CAT1`–`CAT6`, `supabase/migrations/20261125000100`–`20261125001200`): managing campuses, schools, programmes, courses, programme links, aliases, instructors, school links, terms, offerings (including transactional unknown-offering merges), resource types, allowed email domains, tags, user roles, moderator programme/batch scopes, account suspensions, support request reviews, audit log queries, and platform/no-result-search statistics. Every catalogue, link, alias, domain, tag, role, scope, suspension, and review mutation writes an immutable `public.audit_log` entry inside the same transaction (`PROJECT_CONTEXT.md`, `docs/database/application-schema.md`).

---

## Imports

```go
import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/nustverse/nustverse/services/pkg/db"
)
```

---

## Exports

*(Reuses `Campus`, `School`, `Programme`, `Course`, `CourseAlias`, `Instructor`, `Term`, `CourseOffering`, `ResourceType`, and `Tag` from `services/identity-catalogue/internal/repository/catalogue_repo.go`, and `ModeratorScope`, `SupportRequest` from `services/identity-catalogue/internal/repository/profile_repo.go` within `package repository`.)*

```go
package repository

type AllowedEmailDomain struct {
	ID        uuid.UUID  `json:"id"`
	Domain    string     `json:"domain"`
	SchoolID  *uuid.UUID `json:"school_id,omitempty"`
	IsActive  bool       `json:"is_active"`
	CreatedAt time.Time  `json:"created_at"`
}

type AdminUserSummary struct {
	ID               uuid.UUID        `json:"id"`
	Email            string           `json:"email"`
	EmailVerified    bool             `json:"email_verified"`
	DisplayName      string           `json:"display_name"`
	ProgrammeID      *uuid.UUID       `json:"programme_id,omitempty"`
	ProgrammeName    *string          `json:"programme_name,omitempty"`
	AdmissionYear    *int16           `json:"admission_year,omitempty"`
	IsSuspended      bool             `json:"is_suspended"`
	SuspendedAt      *time.Time       `json:"suspended_at,omitempty"`
	SuspensionReason *string          `json:"suspension_reason,omitempty"`
	Roles            []string         `json:"roles"`
	ModeratorScopes  []ModeratorScope `json:"moderator_scopes,omitempty"`
	CreatedAt        time.Time        `json:"created_at"`
}

type AdminUserFilter struct {
	Query       string
	Role        *string
	IsSuspended *bool
	ProgrammeID *uuid.UUID
	Limit       int
	Offset      int
}

type ModeratorScopeInput struct {
	ProgrammeID   uuid.UUID `json:"programme_id"`
	AdmissionYear int16     `json:"admission_year"`
}

type SupportRequestAdminView struct {
	SupportRequest
	RequesterName  string `json:"requester_name"`
	RequesterEmail string `json:"requester_email"`
}

type SupportRequestFilter struct {
	Status   *string
	Category *string
	Limit    int
	Offset   int
}

type AuditLogEntry struct {
	ID         uuid.UUID       `json:"id"`
	ActorID    *uuid.UUID      `json:"actor_id,omitempty"`
	ActorName  *string         `json:"actor_name,omitempty"`
	EntityType string          `json:"entity_type"`
	EntityID   uuid.UUID       `json:"entity_id"`
	Action     string          `json:"action"`
	Reason     *string         `json:"reason,omitempty"`
	Details    json.RawMessage `json:"details"`
	CreatedAt  time.Time       `json:"created_at"`
}

type AuditLogFilter struct {
	ActorID    *uuid.UUID
	EntityType *string
	EntityID   *uuid.UUID
	Action     *string
	Limit      int
	Offset     int
}

type NoResultSearchStat struct {
	Query    string    `json:"query"`
	HitCount int64     `json:"hit_count"`
	LastSeen time.Time `json:"last_seen"`
}

type AdminStats struct {
	TotalUsers             int64                `json:"total_users"`
	VerifiedActiveUsers    int64                `json:"verified_active_users"`
	SuspendedUsers         int64                `json:"suspended_users"`
	PublishedResources     int64                `json:"published_resources"`
	PendingReviewResources int64                `json:"pending_review_resources"`
	HiddenResources        int64                `json:"hidden_resources"`
	CheckFailedResources   int64                `json:"check_failed_resources"`
	PendingSupportRequests int64                `json:"pending_support_requests"`
	PendingCatalogueMod    int64                `json:"pending_catalogue_moderator"`
	PendingCatalogueAdmin  int64                `json:"pending_catalogue_admin"`
	TopNoResultSearches    []NoResultSearchStat `json:"top_no_result_searches"`
}

type CreateCampusParams struct {
	ActorID  uuid.UUID
	Code     string
	Name     string
	City     string
	Location *string
	Reason   string
}

type UpdateCampusParams struct {
	ActorID  uuid.UUID
	ID       uuid.UUID
	Name     *string
	City     *string
	Location *string
	IsActive *bool
	Reason   string
}

type CreateSchoolParams struct {
	ActorID      uuid.UUID
	CampusID     uuid.UUID
	Name         string
	Abbreviation string
	Reason       string
}

type UpdateSchoolParams struct {
	ActorID      uuid.UUID
	ID           uuid.UUID
	Name         *string
	Abbreviation *string
	IsActive     *bool
	Reason       string
}

type CreateProgrammeParams struct {
	ActorID       uuid.UUID
	SchoolID      uuid.UUID
	Name          string
	DurationYears int16
	Reason        string
}

type UpdateProgrammeParams struct {
	ActorID       uuid.UUID
	ID            uuid.UUID
	Name          *string
	DurationYears *int16
	IsActive      *bool
	Reason        string
}

type CreateCourseParams struct {
	ActorID  uuid.UUID
	SchoolID uuid.UUID
	Code     string
	Title    string
	Reason   string
}

type UpdateCourseParams struct {
	ActorID  uuid.UUID
	ID       uuid.UUID
	Code     *string
	Title    *string
	IsActive *bool
	Reason   string
}

type CreateInstructorParams struct {
	ActorID     uuid.UUID
	Name        string
	Description *string
	SchoolIDs   []uuid.UUID
	Reason      string
}

type UpdateInstructorParams struct {
	ActorID     uuid.UUID
	ID          uuid.UUID
	Name        *string
	Description *string
	IsActive    *bool
	Reason      string
}

type CreateTermParams struct {
	ActorID uuid.UUID
	Season  string
	Year    int16
	Reason  string
}

type CreateOfferingParams struct {
	ActorID      uuid.UUID
	CourseID     uuid.UUID
	TermID       *uuid.UUID
	InstructorID *uuid.UUID
	Reason       string
}

type MergeOfferingsParams struct {
	ActorID          uuid.UUID
	SourceOfferingID uuid.UUID
	TargetOfferingID uuid.UUID
	Reason           string
}

type CreateResourceTypeParams struct {
	ActorID     uuid.UUID
	Name        string
	Description *string
	Reason      string
}

type UpdateResourceTypeParams struct {
	ActorID     uuid.UUID
	ID          uuid.UUID
	Name        *string
	Description *string
	IsActive    *bool
	Reason      string
}

type CreateAllowedDomainParams struct {
	ActorID  uuid.UUID
	Domain   string
	SchoolID *uuid.UUID
	Reason   string
}

type UpdateAllowedDomainParams struct {
	ActorID     uuid.UUID
	ID          uuid.UUID
	SchoolID    *uuid.UUID
	ClearSchool bool
	IsActive    *bool
	Reason      string
}

type CreateTagParams struct {
	ActorID uuid.UUID
	Name    string
	Reason  string
}

type UpdateTagParams struct {
	ActorID  uuid.UUID
	ID       uuid.UUID
	Name     *string
	IsActive *bool
	Reason   string
}

type AdminRepository interface {
	CreateCampus(ctx context.Context, p CreateCampusParams) (Campus, error)
	UpdateCampus(ctx context.Context, p UpdateCampusParams) (Campus, error)
	CreateSchool(ctx context.Context, p CreateSchoolParams) (School, error)
	UpdateSchool(ctx context.Context, p UpdateSchoolParams) (School, error)
	CreateProgramme(ctx context.Context, p CreateProgrammeParams) (Programme, error)
	UpdateProgramme(ctx context.Context, p UpdateProgrammeParams) (Programme, error)
	CreateCourse(ctx context.Context, p CreateCourseParams) (Course, error)
	UpdateCourse(ctx context.Context, p UpdateCourseParams) (Course, error)
	LinkCourseProgramme(ctx context.Context, actorID, courseID, programmeID uuid.UUID, reason string) error
	UnlinkCourseProgramme(ctx context.Context, actorID, courseID, programmeID uuid.UUID, reason string) error
	AddCourseAlias(ctx context.Context, actorID, courseID uuid.UUID, alias, reason string) (CourseAlias, error)
	DeleteCourseAlias(ctx context.Context, actorID, courseID, aliasID uuid.UUID, reason string) error
	CreateInstructor(ctx context.Context, p CreateInstructorParams) (Instructor, error)
	UpdateInstructor(ctx context.Context, p UpdateInstructorParams) (Instructor, error)
	LinkInstructorSchool(ctx context.Context, actorID, instructorID, schoolID uuid.UUID, reason string) error
	UnlinkInstructorSchool(ctx context.Context, actorID, instructorID, schoolID uuid.UUID, reason string) error
	CreateTerm(ctx context.Context, p CreateTermParams) (Term, error)
	CreateOffering(ctx context.Context, p CreateOfferingParams) (CourseOffering, error)
	MergeOfferings(ctx context.Context, p MergeOfferingsParams) (int64, error)
	CreateResourceType(ctx context.Context, p CreateResourceTypeParams) (ResourceType, error)
	UpdateResourceType(ctx context.Context, p UpdateResourceTypeParams) (ResourceType, error)
	ListAllowedDomains(ctx context.Context) ([]AllowedEmailDomain, error)
	CreateAllowedDomain(ctx context.Context, p CreateAllowedDomainParams) (AllowedEmailDomain, error)
	UpdateAllowedDomain(ctx context.Context, p UpdateAllowedDomainParams) (AllowedEmailDomain, error)
	CreateTag(ctx context.Context, p CreateTagParams) (Tag, error)
	UpdateTag(ctx context.Context, p UpdateTagParams) (Tag, error)
	ListUsers(ctx context.Context, filter AdminUserFilter) ([]AdminUserSummary, int64, error)
	GrantUserRole(ctx context.Context, actorID, targetUserID uuid.UUID, roleCode, reason string) error
	RevokeUserRole(ctx context.Context, actorID, targetUserID uuid.UUID, roleCode, reason string) error
	ReplaceModeratorScopes(ctx context.Context, actorID, targetUserID uuid.UUID, scopes []ModeratorScopeInput, reason string) error
	SuspendUser(ctx context.Context, actorID, targetUserID uuid.UUID, reason string) error
	UnsuspendUser(ctx context.Context, actorID, targetUserID uuid.UUID, reason string) error
	ListSupportRequests(ctx context.Context, filter SupportRequestFilter) ([]SupportRequestAdminView, int64, error)
	GetSupportRequestTarget(ctx context.Context, requestID uuid.UUID) (userID uuid.UUID, category string, err error)
	ReviewSupportRequest(ctx context.Context, actorID, requestID uuid.UUID, approve bool, reason string) error
	ListAuditLogs(ctx context.Context, filter AuditLogFilter) ([]AuditLogEntry, int64, error)
	GetAdminStats(ctx context.Context) (AdminStats, error)
}

type AdminRepo struct {
	pool *db.Pool
}

func NewAdminRepo(pool *db.Pool) *AdminRepo
```
*(Implements every method declared on `AdminRepository`.)*

Internal helper:
```go
func insertAuditLog(ctx context.Context, tx pgx.Tx, actorID uuid.UUID, entityType string, entityID uuid.UUID, action, reason string, details any) error
```
*(Reuses package-local `escapeLike` from `services/identity-catalogue/internal/repository/catalogue_repo.go`.)*

---

## Connections to Other Files

| File | Relationship |
|---|---|
| `services/pkg/db/postgres.go` | Provides `*db.Pool`, `WithTx`, `WithReadTx`, `MapPGError`, and `*db.AppError` |
| `services/identity-catalogue/internal/repository/catalogue_repo.go` | Shares catalogue structs (`Campus`, `School`, `Programme`, `Course`, `CourseAlias`, `Instructor`, `Term`, `CourseOffering`, `ResourceType`, `Tag`) and package-local `escapeLike` |
| `services/identity-catalogue/internal/repository/profile_repo.go` | Shares `ModeratorScope` and `SupportRequest` structs |
| `services/identity-catalogue/internal/service/admin_service.go` | Consumes `AdminRepository` and all `*Params` / filter / response structs |
| `services/identity-catalogue/cmd/server/main.go` | Instantiates `repository.NewAdminRepo(pool)` |
| `frontend/src/lib/api/types.ts` | Mirrors JSON tags on `AllowedEmailDomain`, `AdminUserSummary`, `ModeratorScopeInput`, `SupportRequestAdminView`, `AuditLogEntry`, `NoResultSearchStat`, and `AdminStats` |

---

## Endpoints / Logic Owned

*(Repository layer — owns no HTTP routes directly; backs `/api/v1/admin/*` routes in `services/identity-catalogue/internal/handler/admin.go`.)*

- **Atomic Audit Logging (`insertAuditLog`, `ADM4`)**:
  - Every mutating method executes inside `r.pool.WithTx` and inserts `(actor_id, entity_type, entity_id, action, reason, details)` into append-only `public.audit_log` before committing.
- **Catalogue CRUD, Links & Aliases (`ADM1`, `CAT1`–`CAT4`, `CAT6`)**:
  - `Create*` / `Update*` methods run `INSERT ... RETURNING` or `UPDATE ... SET ... WHERE id = $1 RETURNING` inside `WithTx`. Deactivations toggle `is_active` rather than deleting referenced entities (`ON DELETE RESTRICT` across all catalogue FKs).
  - `CreateInstructor`: inserts into `public.instructors`, inserts all `p.SchoolIDs` into `public.instructor_schools` (`ON CONFLICT DO NOTHING`), writes `audit_log` (`entity_type = 'instructor'`), and returns `Instructor` with `SchoolIDs`.
  - `LinkCourseProgramme` / `UnlinkCourseProgramme`: inserts/deletes `public.programme_courses` (`404 not_found` on unlink if link does not exist) and writes `audit_log` (`course_programme_linked` / `course_programme_unlinked`).
  - `AddCourseAlias` / `DeleteCourseAlias`: mutates `public.course_aliases` (DB trigger `aliases_search` refreshes `public.resource_search_documents` automatically per `20261125000700`) and writes `audit_log`.
  - `LinkInstructorSchool` / `UnlinkInstructorSchool`: mutates `public.instructor_schools` and writes `audit_log`.
  - `UpdateAllowedDomain`: updates `school_id` (`NULL` if `p.ClearSchool`, `$new` if `p.SchoolID != nil`, unchanged otherwise) and `is_active`, plus writes `audit_log`.
  - `UpdateCourse` / `UpdateTag`: updating `courses.code`/`title` or `tags.name` fires PostgreSQL triggers `courses_search` / `tags_search` (`20261125000700`) automatically inside the transaction.
- **Offering Creation & Unknown-Offering Merge (`CAT3`, `docs/database/academic-catalogue.md`)**:
  - `CreateOffering`: inserts into `public.course_offerings (course_id, term_id, instructor_id)` relying on `UNIQUE NULLS NOT DISTINCT (course_id, term_id, instructor_id)`, joins `courses`/`terms`/`instructors`, and writes `audit_log`.
  - `MergeOfferings`: inside `WithTx`:
    1. Locks both `source_offering_id` and `target_offering_id` in `public.course_offerings` ordered by `id ASC` (`WHERE id IN ($1, $2) ORDER BY id FOR UPDATE`) to prevent deadlocks; returns `404 not_found` if fewer than 2 rows exist.
    2. Verifies `source.course_id == target.course_id`; otherwise returns `422 validation_error` (`"Offerings must belong to the same course"`).
    3. Executes `UPDATE public.resources SET offering_id = $target WHERE offering_id = $source` (trigger `offerings_search` / `resources_search` refreshes `resource_search_documents` for published resources), capturing `RowsAffected()`.
    4. Executes `DELETE FROM public.course_offerings WHERE id = $source`.
    5. Inserts `audit_log` (`entity_type = 'course_offering'`, `entity_id = targetID`, `action = 'merged'`, `details = {"source_offering_id": sourceID, "reassigned_resources": count}`).
- **User Directory, Roles, Moderator Scopes & Suspensions (`ADM2`, `MOD1`, `SEC7`)**:
  - `ListUsers`: executes inside `WithReadTx`, joining `public.profiles p JOIN auth.users u ON u.id = p.id LEFT JOIN public.programmes pr ON pr.id = p.programme_id` with optional `Query` (escaped `ILIKE` on `p.display_name` / `u.email`), `Role`, `IsSuspended`, and `ProgrammeID` filters, then hydrates `Roles` (`public.user_roles`) and `ModeratorScopes` (`public.moderator_scopes` joined with `programmes.name`) for the returned page.
  - `GrantUserRole`: verifies target `public.profiles` row exists (`404` if missing), inserts `(targetUserID, roleCode, actorID)` into `public.user_roles ON CONFLICT (user_id, role_code) DO NOTHING`, and writes `audit_log` (`entity_type = 'user'`, `entity_id = targetUserID`, `action = 'role_granted'`).
  - `RevokeUserRole`: rejects `'student'` (`422`) and self-revocation of `'administrator'` (`409`), deletes from `public.user_roles WHERE user_id = $1 AND role_code = $2` (`404` if role was not held; cascades `public.moderator_scopes` when `roleCode == "moderator"` per `20261125000200`), and writes `audit_log` (`role_revoked`).
  - `ReplaceModeratorScopes`: locks `SELECT 1 FROM public.user_roles WHERE user_id = $1 AND role_code = 'moderator' FOR UPDATE` (returns `409 conflict` `"User must hold the moderator role before assigning scopes"` on `pgx.ErrNoRows`), deletes existing `public.moderator_scopes WHERE user_id = $1`, inserts all `(targetUserID, 'moderator', scope.ProgrammeID, scope.AdmissionYear, actorID)` rows, and writes `audit_log` (`moderator_scopes_updated`).
  - `SuspendUser` / `UnsuspendUser`: locks `public.profiles WHERE id = $1 FOR UPDATE` (`404` if missing), updates `suspended_at = now(), suspension_reason = $2` (or `NULL, NULL` on unsuspend), and writes `audit_log` (`user_suspended` / `user_unsuspended`).
- **Support Request Review (`PROF5`, `ADM4`, `20261125001200`)**:
  - `ListSupportRequests`: joins `public.support_requests sr JOIN public.profiles p ON p.id = sr.user_id JOIN auth.users u ON u.id = sr.user_id` with optional `Status` and `Category` filters, ordered oldest-pending first (`CASE WHEN sr.status = 'pending' THEN 0 ELSE 1 END, CASE WHEN sr.status = 'pending' THEN sr.created_at END ASC, sr.created_at DESC, sr.id DESC`).
  - `GetSupportRequestTarget`: executes `SELECT user_id, category FROM public.support_requests WHERE id = $1` inside `WithReadTx` (`404` if missing) so `AdminService` can invalidate `auth:actor:{userID}` when approving a `batch_correction`.
  - `ReviewSupportRequest`: executes `SELECT app_private.review_support_request($1, $2, $3, $4)` inside `WithTx`.
- **Audit Logs & Platform Stats (`ADM4`, `ADM5`)**:
  - `ListAuditLogs`: queries `public.audit_log a LEFT JOIN public.profiles p ON p.id = a.actor_id` with optional `ActorID`, `EntityType`, `EntityID`, and `Action` filters ordered `a.created_at DESC, a.id DESC`.
  - `GetAdminStats`: executes inside `WithReadTx`:
    - `public.profiles`: `count(*)`, `count(*) FILTER (WHERE app_private.is_active_student(id))`, `count(*) FILTER (WHERE suspended_at IS NOT NULL)`.
    - `public.resources`: counts for `'published'`, `'pending_review'`, `'hidden'`, `'check_failed'`.
    - `public.support_requests`: `count(*) FILTER (WHERE status = 'pending')`.
    - `public.catalogue_requests`: counts for `'pending_moderator'` and `'pending_admin'`.
    - `public.search_no_results`: `SELECT query, count(*) AS hit_count, max(created_at) AS last_seen FROM public.search_no_results GROUP BY query ORDER BY hit_count DESC, last_seen DESC LIMIT 20`.

---

## DB Tables & Columns Touched

| Table / Function | Columns / Signature | Operations |
|---|---|---|
| `public.campuses`, `public.schools`, `public.programmes`, `public.courses` | All columns per `20261125000100` (`normalized_code` generated) | SELECT, INSERT, UPDATE |
| `public.programme_courses`, `public.course_aliases`, `public.instructors`, `public.instructor_schools` | All columns per `20261125000100` | SELECT, INSERT, UPDATE, DELETE |
| `public.terms`, `public.course_offerings`, `public.resource_types`, `public.allowed_email_domains`, `public.tags` | All columns per `20261125000100` & `20261125000300` | SELECT, INSERT, UPDATE, DELETE (`course_offerings` on merge) |
| `public.profiles`, `public.user_roles`, `public.moderator_scopes` | `id`, `admission_year`, `suspended_at`, `suspension_reason` / `user_id`, `role_code`, `granted_by` / `programme_id`, `admission_year`, `assigned_by` | SELECT, INSERT, UPDATE, DELETE |
| `public.support_requests`, `public.catalogue_requests`, `public.resources`, `public.search_no_results` | Status, `offering_id`, `query`, `created_at` | SELECT, UPDATE (`resources.offering_id` on merge; `support_requests` via RPC) |
| `auth.users` | `id`, `email`, `email_confirmed_at` | SELECT (admin directory & support review only) |
| `public.audit_log` | `id`, `actor_id`, `entity_type`, `entity_id`, `action`, `reason`, `details`, `created_at` | SELECT, INSERT (append-only) |
| `app_private.review_support_request` / `app_private.is_active_student` | `(uuid, uuid, boolean, text)` / `(uuid)` | SELECT (RPC) |

---

## Error Handling

- Maps all PostgreSQL errors via `db.MapPGError(err)`:
  - `pgx.ErrNoRows` / `P0002` -> `404 not_found`
  - `23505` (`campuses_code_key`, `schools_campus_id_abbreviation_key`, `programmes_school_name_key`, `courses_school_id_normalized_code_key`, `course_aliases_course_alias_key`, `terms_year_season_key`, `course_offerings_course_id_term_id_instructor_id_key`, `allowed_email_domains_domain_key`, `resource_types_name_key`, `tags_name_key`) -> `409 conflict`
  - `23503` (missing `campus_id`/`school_id`/`programme_id`/`course_id`) / `23514` (`campuses_code_format`, `allowed_email_domains_format`, `profiles_suspension_reason_required`, etc.) -> `422 validation_error`
  - `42501` (`"Administrator required"`) -> `403 forbidden`
  - `P0001` (`"Request already reviewed"` -> `409 conflict`; `"Decision and reason required"` -> `422 validation_error`)
- Explicit `422` when `MergeOfferings` sources and targets belong to different courses, and `409` when `ReplaceModeratorScopes` targets a user without `'moderator'`.

---

## Config / Env Vars

- None directly; uses `*db.Pool` configured via `DATABASE_URL` in `services/identity-catalogue/cmd/server/main.go`.

---

## Test Notes

- Integration tests (`admin_repo_test.go`) against disposable PostgreSQL 17.12 (`supabase/migrations/20261125000100`–`20261125001200`):
  - `CreateCourse` rejects `CS 330` and `cs-330` in the same school (`409 conflict`) while allowing `CS 330` in a different school.
  - `MergeOfferings` locks both offerings, moves `resources` from an unknown-term offering to a known offering, refreshes `resource_search_documents`, deletes the source offering, writes `audit_log`, and rejects cross-course merges (`422`).
  - `GrantUserRole`, `ReplaceModeratorScopes`, and `RevokeUserRole` reject scopes without `'moderator'` (`409`), cascade-delete `moderator_scopes` on `'moderator'` revocation, and write `audit_log`.
  - `ReviewSupportRequest` updates `profiles.admission_year` on approved `batch_correction` without altering `batch_self_changes`, keeps `reason` and `review_reason` distinct (`20261125001200`), and appends `audit_log`.
  - Verify `audit_log` rejects `UPDATE`/`DELETE` via `audit_append_only` trigger.
