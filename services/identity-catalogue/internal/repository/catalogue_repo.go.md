# `services/identity-catalogue/internal/repository/catalogue_repo.go`

## Purpose

Encapsulates all PostgreSQL 17.12 reads and request-workflow persistence for the academic catalogue (`campuses`, `schools`, `programmes`, `courses`, `programme_courses`, `course_aliases`, `instructors`, `instructor_schools`, `terms`, `course_offerings`, `resource_types`, `tags`, `allowed_email_domains`), pre-auth registration email domain verification (`AUTH1`), and the two-stage student -> moderator -> administrator catalogue request workflow (`CAT1`–`CAT6`, `SRCH1`–`SRCH2`, `UPL1`, `UPL6`, `MOD1`–`MOD2`, `supabase/migrations/20261125000100_create_academic_catalogue.sql`, `20261125000300_create_resource_uploads.sql`, `20261125000400_create_moderation.sql`, `20261125000800_complete_workflow_helpers.sql`, `20261125001100_link_draft_catalogue_requests.sql`). Uses parameterized SQL via `db.Pool` (`nustverse_backend` role) and `app_private.*` helpers.

---

## Imports

```go
import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"unicode"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/nustverse/nustverse/services/pkg/db"
)
```
*(Plus `"time"` for `CreatedAt` / `ReviewedAt` fields on exported DTOs.)*

---

## Exports

```go
package repository

type Campus struct {
	ID        uuid.UUID `json:"id"`
	Code      string    `json:"code"`
	Name      string    `json:"name"`
	City      string    `json:"city"`
	Location  *string   `json:"location,omitempty"`
	IsActive  bool      `json:"is_active"`
	CreatedAt time.Time `json:"created_at"`
}

type School struct {
	ID           uuid.UUID `json:"id"`
	CampusID     uuid.UUID `json:"campus_id"`
	CampusCode   string    `json:"campus_code,omitempty"`
	Name         string    `json:"name"`
	Abbreviation string    `json:"abbreviation"`
	IsActive     bool      `json:"is_active"`
	CreatedAt    time.Time `json:"created_at"`
}

type Programme struct {
	ID            uuid.UUID `json:"id"`
	SchoolID      uuid.UUID `json:"school_id"`
	SchoolAbbr    string    `json:"school_abbreviation,omitempty"`
	CampusID      uuid.UUID `json:"campus_id,omitempty"`
	Name          string    `json:"name"`
	DurationYears int16     `json:"duration_years"`
	IsActive      bool      `json:"is_active"`
	CreatedAt     time.Time `json:"created_at"`
}

type CourseAlias struct {
	ID        uuid.UUID `json:"id"`
	CourseID  uuid.UUID `json:"course_id"`
	Alias     string    `json:"alias"`
	CreatedAt time.Time `json:"created_at"`
}

type Course struct {
	ID             uuid.UUID `json:"id"`
	SchoolID       uuid.UUID `json:"school_id"`
	SchoolAbbr     string    `json:"school_abbreviation,omitempty"`
	Code           string    `json:"code"`
	NormalizedCode string    `json:"normalized_code"`
	Title          string    `json:"title"`
	IsActive       bool      `json:"is_active"`
	CreatedAt      time.Time `json:"created_at"`
}

type CourseDetail struct {
	Course
	Aliases    []CourseAlias `json:"aliases"`
	Programmes []Programme   `json:"programmes"`
}

type Instructor struct {
	ID          uuid.UUID   `json:"id"`
	Name        string      `json:"name"`
	Description *string     `json:"description,omitempty"`
	SchoolIDs   []uuid.UUID `json:"school_ids,omitempty"`
	IsActive    bool        `json:"is_active"`
	CreatedAt   time.Time   `json:"created_at"`
}

type Term struct {
	ID        uuid.UUID `json:"id"`
	Season    string    `json:"season"` // "Spring" | "Summer" | "Fall" | "Winter"
	Year      int16     `json:"year"`
	CreatedAt time.Time `json:"created_at"`
}

type ResourceType struct {
	ID          uuid.UUID `json:"id"`
	Name        string    `json:"name"`
	Description *string   `json:"description,omitempty"`
	IsActive    bool      `json:"is_active"`
	CreatedAt   time.Time `json:"created_at"`
}

type CourseOffering struct {
	ID             uuid.UUID  `json:"id"`
	CourseID       uuid.UUID  `json:"course_id"`
	CourseCode     string     `json:"course_code"`
	CourseTitle    string     `json:"course_title"`
	TermID         *uuid.UUID `json:"term_id,omitempty"`
	TermSeason     *string    `json:"term_season,omitempty"`
	TermYear       *int16     `json:"term_year,omitempty"`
	InstructorID   *uuid.UUID `json:"instructor_id,omitempty"`
	InstructorName *string    `json:"instructor_name,omitempty"`
	CreatedAt      time.Time  `json:"created_at"`
}

type Tag struct {
	ID        uuid.UUID `json:"id"`
	Name      string    `json:"name"`
	IsActive  bool      `json:"is_active"`
	CreatedAt time.Time `json:"created_at"`
}

type CatalogueRequest struct {
	ID                     uuid.UUID  `json:"id"`
	ResourceID             *uuid.UUID `json:"resource_id,omitempty"`
	RequesterID            uuid.UUID  `json:"requester_id"`
	RequesterName          string     `json:"requester_name,omitempty"`
	ProgrammeID            uuid.UUID  `json:"programme_id"`
	ProgrammeName          string     `json:"programme_name,omitempty"`
	Kind                   string     `json:"kind"` // "course" | "instructor" | "term" | "resource_type"
	ProposedName           string     `json:"proposed_name"`
	ProposedCode           *string    `json:"proposed_code,omitempty"`
	Details                *string    `json:"details,omitempty"`
	Status                 string     `json:"status"` // "pending_moderator" | "pending_admin" | "approved" | "rejected"
	ResolvedCourseID       *uuid.UUID `json:"resolved_course_id,omitempty"`
	ResolvedInstructorID   *uuid.UUID `json:"resolved_instructor_id,omitempty"`
	ResolvedTermID         *uuid.UUID `json:"resolved_term_id,omitempty"`
	ResolvedResourceTypeID *uuid.UUID `json:"resolved_resource_type_id,omitempty"`
	ReviewedBy             *uuid.UUID `json:"reviewed_by,omitempty"`
	ReviewedAt             *time.Time `json:"reviewed_at,omitempty"`
	ReviewReason           *string    `json:"review_reason,omitempty"`
	CreatedAt              time.Time  `json:"created_at"`
}

type CourseFilter struct {
	SchoolID        *uuid.UUID
	ProgrammeID     *uuid.UUID
	Query           string
	IncludeInactive bool
	Limit           int
	Offset          int
}

type InstructorFilter struct {
	SchoolID        *uuid.UUID
	Query           string
	IncludeInactive bool
	Limit           int
	Offset          int
}

type OfferingFilter struct {
	CourseID     *uuid.UUID
	TermID       *uuid.UUID
	InstructorID *uuid.UUID
	Limit        int
	Offset       int
}

type CatalogueRequestFilter struct {
	Status      *string
	ProgrammeID *uuid.UUID
	Kind        *string
	Limit       int
	Offset      int
}

type CreateCatalogueRequestParams struct {
	RequesterID  uuid.UUID
	ProgrammeID  uuid.UUID
	ResourceID   *uuid.UUID
	Kind         string
	ProposedName string
	ProposedCode *string
	Details      *string
}

type ReviewCatalogueRequestParams struct {
	ActorID    uuid.UUID
	RequestID  uuid.UUID
	Decision   string // "pending_admin" | "approved" | "rejected"
	Reason     string
	ResolvedID *uuid.UUID
}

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

type CatalogueRepo struct {
	pool *db.Pool
}

func NewCatalogueRepo(pool *db.Pool) *CatalogueRepo
func (r *CatalogueRepo) IsAllowedRegistrationEmail(ctx context.Context, email string) (bool, error)
func (r *CatalogueRepo) ListActiveAllowedDomains(ctx context.Context) ([]string, error)
func (r *CatalogueRepo) ListCampuses(ctx context.Context, includeInactive bool) ([]Campus, error)
func (r *CatalogueRepo) ListSchools(ctx context.Context, campusID *uuid.UUID, includeInactive bool) ([]School, error)
func (r *CatalogueRepo) ListProgrammes(ctx context.Context, schoolID *uuid.UUID, includeInactive bool) ([]Programme, error)
func (r *CatalogueRepo) ListCourses(ctx context.Context, filter CourseFilter) ([]Course, int64, error)
func (r *CatalogueRepo) GetCourse(ctx context.Context, courseID uuid.UUID) (CourseDetail, error)
func (r *CatalogueRepo) ListInstructors(ctx context.Context, filter InstructorFilter) ([]Instructor, int64, error)
func (r *CatalogueRepo) ListTerms(ctx context.Context) ([]Term, error)
func (r *CatalogueRepo) ListResourceTypes(ctx context.Context, includeInactive bool) ([]ResourceType, error)
func (r *CatalogueRepo) ListOfferings(ctx context.Context, filter OfferingFilter) ([]CourseOffering, int64, error)
func (r *CatalogueRepo) ListTags(ctx context.Context, includeInactive bool) ([]Tag, error)
func (r *CatalogueRepo) CreateCatalogueRequest(ctx context.Context, params CreateCatalogueRequestParams) (CatalogueRequest, error)
func (r *CatalogueRepo) ListCatalogueRequestsByUser(ctx context.Context, userID uuid.UUID, limit, offset int) ([]CatalogueRequest, int64, error)
func (r *CatalogueRepo) ListCatalogueRequestQueue(ctx context.Context, actorID uuid.UUID, isAdmin bool, filter CatalogueRequestFilter) ([]CatalogueRequest, int64, error)
func (r *CatalogueRepo) ReviewCatalogueRequest(ctx context.Context, params ReviewCatalogueRequestParams) (CatalogueRequest, error)
```

Internal helpers:
```go
func escapeLike(q string) string
func normalizeCourseCodeQuery(q string) string
func getCatalogueRequestByID(ctx context.Context, q db.Querier, requestID uuid.UUID) (CatalogueRequest, error)
```

---

## Connections to Other Files

| File | Relationship |
|---|---|
| `services/pkg/db/postgres.go` | Provides `*db.Pool`, `WithReadTx`, `WithTx`, `MapPGError`, and `db.Querier` |
| `services/identity-catalogue/internal/service/catalogue_service.go` | Consumes `CatalogueRepository` and DTOs; enforces validation and RBAC before calling repo |
| `services/identity-catalogue/internal/repository/admin_repo.go` | Reuses `Campus`, `School`, `Programme`, `Course`, `CourseAlias`, `Instructor`, `Term`, `CourseOffering`, `ResourceType`, and `Tag` structs in `package repository` |
| `services/identity-catalogue/cmd/server/main.go` | Instantiates `repository.NewCatalogueRepo(pool)` |
| `frontend/src/lib/api/types.ts` | Mirrors JSON tags on `Campus`, `School`, `Programme`, `Course`, `CourseDetail`, `CourseAlias`, `Instructor`, `Term`, `ResourceType`, `CourseOffering`, `Tag`, and `CatalogueRequest` |

---

## Endpoints / Logic Owned

*(Repository layer — owns no HTTP routes directly; backs `/api/v1/auth/allowed-domains`, `/internal/auth/hooks/before-user-created`, `/api/v1/catalogue/*`, and `/api/v1/me/catalogue-requests`.)*

- **`IsAllowedRegistrationEmail` & `ListActiveAllowedDomains` (`AUTH1`)**:
  - `IsAllowedRegistrationEmail`: executes `SELECT app_private.is_allowed_registration_email($1)` inside `WithReadTx` (checks `is_active = true` and `lower(split_part(email, '@', 2))` against `public.allowed_email_domains`).
  - `ListActiveAllowedDomains`: queries `SELECT domain FROM public.allowed_email_domains WHERE is_active = true ORDER BY domain ASC` (returns active domain strings only; omits `id` and `school_id`).
- **`ListCampuses` / `ListSchools` / `ListProgrammes` / `ListResourceTypes` / `ListTags` (`CAT1`, `CAT2`, `UPL1`)**:
  - Execute parameterized `WithReadTx` queries ordered deterministically (`campuses` by `code ASC`, `schools` joined with `campuses.code` by `abbreviation ASC`, `programmes` joined with `schools.abbreviation` & `schools.campus_id` by `name ASC`, `resource_types` & `tags` by `name ASC`), filtering `is_active = true` when `!includeInactive`.
- **`ListCourses` (`CAT1`, `CAT2`, `CAT6`, `SRCH1`, `SRCH2`)**:
  - Joins `public.courses c JOIN public.schools s ON s.id = c.school_id`.
  - Applies optional filters: `c.school_id = $...`, `EXISTS (SELECT 1 FROM public.programme_courses pc WHERE pc.course_id = c.id AND pc.programme_id = $...)` (no `recommended_semester` per `CAT2` refinement), `c.is_active = true` unless `filter.IncludeInactive`.
  - When `filter.Query` is non-empty: computes `escaped := escapeLike(q)` (escaping `\`, `%`, `_`) and `normQ := escapeLike(normalizeCourseCodeQuery(q))` (stripping all whitespace and `-` and uppercasing, matching `courses.normalized_code`), then matches `(c.normalized_code ILIKE '%' || normQ || '%' ESCAPE '\' OR c.title ILIKE '%' || escaped || '%' ESCAPE '\' OR EXISTS (SELECT 1 FROM public.course_aliases a WHERE a.course_id = c.id AND a.alias ILIKE '%' || escaped || '%' ESCAPE '\'))`.
  - Returns `[]Course{}` and total count via `count(*) OVER()` (with separate count fallback if `offset > 0` returns zero rows).
- **`GetCourse` (`CAT2`, `CAT6`)**:
  - Runs inside `WithReadTx`: fetches `Course` + `schools.abbreviation` (`404 not_found` on `pgx.ErrNoRows`), linked `public.course_aliases` (`ORDER BY alias ASC`), and linked `public.programmes` via `public.programme_courses` (`ORDER BY name ASC`).
- **`ListInstructors` (`CAT4`)**:
  - Queries `public.instructors i` with optional `school_id` (`EXISTS (SELECT 1 FROM public.instructor_schools isc WHERE isc.instructor_id = i.id AND isc.school_id = $...)`), `i.is_active = true` unless `filter.IncludeInactive`, and `i.name ILIKE '%' || escapeLike(q) || '%' ESCAPE '\'`, aggregating `COALESCE(array_agg(isc.school_id ORDER BY isc.school_id) FILTER (WHERE isc.school_id IS NOT NULL), '{}')` so instructors without school links scan cleanly.
- **`ListTerms` (`CAT1`)**:
  - Queries `SELECT id, season, year, created_at FROM public.terms ORDER BY year DESC, CASE season WHEN 'Winter' THEN 4 WHEN 'Fall' THEN 3 WHEN 'Summer' THEN 2 ELSE 1 END DESC`.
- **`ListOfferings` (`CAT3`)**:
  - Queries `public.course_offerings o JOIN public.courses c ON c.id = o.course_id LEFT JOIN public.terms t ON t.id = o.term_id LEFT JOIN public.instructors i ON i.id = o.instructor_id` with optional `o.course_id`, `o.term_id`, and `o.instructor_id` filters, preserving `NULL` `term_id`/`instructor_id` (`"Not sure"` offerings), ordered by `t.year DESC NULLS LAST, c.code ASC, i.name ASC NULLS LAST, o.id ASC`.
- **`CreateCatalogueRequest` (`CAT5`, `UPL6`, `20261125001100`)**:
  - Runs inside `WithTx`.
  - If `params.ResourceID != nil` (draft-linked option request): executes `SELECT app_private.request_contribution_option($1, $2, $3, $4, $5)` (which checks active student, contribution ownership, editable `draft`/`changes_requested` state, and reads `programme_id` from `public.profiles`); if `params.Details != nil`, updates `public.catalogue_requests SET details = $2 WHERE id = $1`.
  - If `params.ResourceID == nil` (standalone request): executes `INSERT INTO public.catalogue_requests (requester_id, programme_id, kind, proposed_name, proposed_code, details) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`.
  - Hydrates and returns the full `CatalogueRequest` via `getCatalogueRequestByID`.
- **`ListCatalogueRequestsByUser`**:
  - Queries `public.catalogue_requests q` joined with `public.profiles rp` and `public.programmes pr` where `q.requester_id = $1`, ordered `q.created_at DESC, q.id DESC`, returning `review_reason`, `reviewed_at`, and `resolved_*_id` columns (`20261125001100`).
- **`ListCatalogueRequestQueue` (`MOD1`, `MOD2`, `CAT5`)**:
  - Runs inside `WithReadTx`, joining `public.catalogue_requests q`, `public.profiles rp`, and `public.programmes pr`.
  - When `!isAdmin`: **always** enforces `q.status = 'pending_moderator'` AND `EXISTS (SELECT 1 FROM public.moderator_scopes ms WHERE ms.user_id = $1 AND ms.programme_id = q.programme_id)` (ignoring any arbitrary `filter.Status`).
  - When `isAdmin`: defaults to `q.status = 'pending_admin'` unless `filter.Status` is specified; applies optional `filter.ProgrammeID` and `filter.Kind`.
  - Orders oldest-first (`q.created_at ASC, q.id ASC`) per `MOD2`.
- **`ReviewCatalogueRequest` (`CAT5`, `ADM4`, `20261125001100`)**:
  - Executes `SELECT app_private.review_catalogue_request($1, $2, $3, $4, $5)` inside `WithTx`, then fetches and returns the updated `CatalogueRequest` via `getCatalogueRequestByID`.

---

## DB Tables & Columns Touched

| Table / Function | Columns / Signature | Operations |
|---|---|---|
| `public.allowed_email_domains` | `domain`, `is_active` | SELECT |
| `public.campuses` | `id`, `code`, `name`, `city`, `location`, `is_active`, `created_at` | SELECT |
| `public.schools` | `id`, `campus_id`, `name`, `abbreviation`, `is_active`, `created_at` | SELECT |
| `public.programmes` | `id`, `school_id`, `name`, `duration_years`, `is_active`, `created_at` | SELECT |
| `public.courses` | `id`, `school_id`, `code`, `normalized_code`, `title`, `is_active`, `created_at` | SELECT |
| `public.programme_courses` | `programme_id`, `course_id` | SELECT |
| `public.course_aliases` | `id`, `course_id`, `alias`, `created_at` | SELECT |
| `public.instructors` / `public.instructor_schools` | `id`, `name`, `description`, `is_active`, `created_at` / `instructor_id`, `school_id` | SELECT |
| `public.terms` | `id`, `season`, `year`, `created_at` | SELECT |
| `public.resource_types` | `id`, `name`, `description`, `is_active`, `created_at` | SELECT |
| `public.course_offerings` | `id`, `course_id`, `term_id`, `instructor_id`, `created_at` | SELECT |
| `public.tags` | `id`, `name`, `is_active`, `created_at` | SELECT |
| `public.catalogue_requests` | `id`, `resource_id`, `requester_id`, `programme_id`, `kind`, `proposed_name`, `proposed_code`, `details`, `status`, `resolved_course_id`, `resolved_instructor_id`, `resolved_term_id`, `resolved_resource_type_id`, `reviewed_by`, `reviewed_at`, `review_reason`, `created_at` | SELECT, INSERT, UPDATE |
| `public.profiles`, `public.moderator_scopes`, `public.audit_log` | `id`, `display_name`, `programme_id` / `user_id`, `programme_id` / audit columns | SELECT / INSERT (via `review_catalogue_request`) |
| `app_private.is_allowed_registration_email` | `(text) -> boolean` | SELECT (RPC) |
| `app_private.request_contribution_option` | `(uuid, uuid, text, text, text) -> uuid` | SELECT (RPC) |
| `app_private.review_catalogue_request` | `(uuid, uuid, text, text, uuid) -> void` | SELECT (RPC) |

---

## Error Handling

- Maps all PostgreSQL errors via `db.MapPGError(err)`:
  - `pgx.ErrNoRows` / `P0002` -> `404 not_found`
  - `42501` (`"Verified complete profile required"`, `"Contribution owner required"`, `"Invalid catalogue review or reviewer"`) -> `403 forbidden`
  - `23505` (`catalogue_requests_open_choice_key`) -> `409 conflict` (`"An open request for this resource option already exists"`)
  - `23514` (`catalogue_requests_kind_check`, `catalogue_requests_resolution_check`, `catalogue_requests_decline_reason_check`) / `23503` (invalid `resolved_id` FK) -> `422 validation_error`
  - `P0001` (`"A missing option must be requested from an editable draft"`) -> `409 conflict`
- Normalizes all returned slices to non-nil empty slices (`[]T{}`).

---

## Config / Env Vars

- None directly; uses `*db.Pool` configured via `DATABASE_URL` in `services/identity-catalogue/cmd/server/main.go`.

---

## Test Notes

- Integration tests (`catalogue_repo_test.go`) against disposable PostgreSQL 17.12 (`supabase/migrations/20261125000100`–`20261125001200`):
  - `IsAllowedRegistrationEmail` accepts active domains case-insensitively and rejects inactive or unknown domains.
  - `ListCourses` matches `CS 330`, `CS-330`, `cs330` via `normalized_code`, matches `course_aliases`, escapes literal `%`/`_` in `q`, and joins `programme_courses` cleanly.
  - `ListOfferings` preserves `NULL` `term_id` / `instructor_id` (`"Not sure"`) offerings.
  - `CreateCatalogueRequest` with `ResourceID != nil` rejects non-owners (`403`), rejects `published` resources (`409`), and rejects a second open request of the same `kind` on the same draft (`409`).
  - `ListCatalogueRequestQueue` restricts moderators strictly to `pending_moderator` within `moderator_scopes.programme_id` ordered `created_at ASC`.
  - `ReviewCatalogueRequest` rejects `rejected` without a reason (`422`), rejects `approved` with nonexistent `resolved_id` (`422`), rejects out-of-scope moderators (`403`), and records `reviewed_by`, `reviewed_at`, `review_reason`, and `audit_log` atomically.
