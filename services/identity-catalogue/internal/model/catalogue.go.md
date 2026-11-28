# `services/identity-catalogue/internal/model/catalogue.go`

## Purpose
Defines Go domain structs, enum constants, filter/request types, and normalization/validation helpers for the academic catalogue, allowed registration email domains, dynamic resource types, tags, and the two-stage catalogue request workflow (`AUTH1`, `CAT1-6`, `SRCH1-2`, `UPL1`, `UPL6`, `ADM1`, `20261125000100`, `20261125000300`, `20261125000400`, `20261125001100`).


## Imports
- `regexp`
- `strings`
- `time`
- `github.com/google/uuid`

## Exports
```go
package model

type TermSeason string

const (
	SeasonSpring TermSeason = "Spring"
	SeasonSummer TermSeason = "Summer"
	SeasonFall   TermSeason = "Fall"
	SeasonWinter TermSeason = "Winter"
)

type CatalogueRequestKind string

const (
	RequestKindCourse       CatalogueRequestKind = "course"
	RequestKindInstructor   CatalogueRequestKind = "instructor"
	RequestKindTerm         CatalogueRequestKind = "term"
	RequestKindResourceType CatalogueRequestKind = "resource_type"
)

type CatalogueRequestStatus string

const (
	RequestStatusPendingModerator CatalogueRequestStatus = "pending_moderator"
	RequestStatusPendingAdmin     CatalogueRequestStatus = "pending_admin"
	RequestStatusApproved         CatalogueRequestStatus = "approved"
	RequestStatusRejected         CatalogueRequestStatus = "rejected"
)

type Campus struct {
	ID        uuid.UUID `json:"id"`
	Code      string    `json:"code"` // ^[A-Z0-9]+(-[A-Z0-9]+)*$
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
	Abbreviation string    `json:"abbreviation"` // unique within campus
	IsActive     bool      `json:"is_active"`
	CreatedAt    time.Time `json:"created_at"`
}

type Programme struct {
	ID            uuid.UUID `json:"id"`
	SchoolID      uuid.UUID `json:"school_id"`
	SchoolAbbr    string    `json:"school_abbreviation,omitempty"`
	CampusID      uuid.UUID `json:"campus_id,omitempty"`
	Name          string    `json:"name"` // unique ignoring case within school
	DurationYears int16     `json:"duration_years"` // > 0
	IsActive      bool      `json:"is_active"`
	CreatedAt     time.Time `json:"created_at"`
}

type Course struct {
	ID             uuid.UUID `json:"id"`
	SchoolID       uuid.UUID `json:"school_id"`
	SchoolAbbr     string    `json:"school_abbreviation,omitempty"`
	Code           string    `json:"code"`            // e.g. "CS 330"
	NormalizedCode string    `json:"normalized_code"` // DB-generated, e.g. "CS330"
	Title          string    `json:"title"`
	IsActive       bool      `json:"is_active"`
	CreatedAt      time.Time `json:"created_at"`
}

type CourseAlias struct {
	ID        uuid.UUID `json:"id"`
	CourseID  uuid.UUID `json:"course_id"`
	Alias     string    `json:"alias"`
	CreatedAt time.Time `json:"created_at"`
}

type CourseDetail struct {
	Course
	Aliases    []CourseAlias `json:"aliases"`
	Programmes []Programme   `json:"programmes"`
}

// ProgrammeCourse represents public.programme_courses (shared courses, no recommended semester per CAT2).
type ProgrammeCourse struct {
	ProgrammeID uuid.UUID `json:"programme_id"`
	CourseID    uuid.UUID `json:"course_id"`
	CreatedAt   time.Time `json:"created_at"`
}

type Instructor struct {
	ID          uuid.UUID   `json:"id"`
	Name        string      `json:"name"`
	Description *string     `json:"description,omitempty"`
	SchoolIDs   []uuid.UUID `json:"school_ids,omitempty"`
	IsActive    bool        `json:"is_active"`
	CreatedAt   time.Time   `json:"created_at"`
}

type InstructorSchool struct {
	InstructorID uuid.UUID `json:"instructor_id"`
	SchoolID     uuid.UUID `json:"school_id"`
	CreatedAt    time.Time `json:"created_at"`
}

type Term struct {
	ID        uuid.UUID  `json:"id"`
	Season    TermSeason `json:"season"` // "Spring" | "Summer" | "Fall" | "Winter"
	Year      int16      `json:"year"`   // 1..9999
	CreatedAt time.Time  `json:"created_at"`
}

type CourseOffering struct {
	ID             uuid.UUID   `json:"id"`
	CourseID       uuid.UUID   `json:"course_id"`
	CourseCode     string      `json:"course_code,omitempty"`
	CourseTitle    string      `json:"course_title,omitempty"`
	TermID         *uuid.UUID  `json:"term_id,omitempty"`       // NULL displays as "Not sure"
	TermSeason     *TermSeason `json:"term_season,omitempty"`
	TermYear       *int16      `json:"term_year,omitempty"`
	InstructorID   *uuid.UUID  `json:"instructor_id,omitempty"` // NULL displays as "Not sure"
	InstructorName *string     `json:"instructor_name,omitempty"`
	Course         *Course     `json:"course,omitempty"`
	Term           *Term       `json:"term,omitempty"`
	Instructor     *Instructor `json:"instructor,omitempty"`
	CreatedAt      time.Time   `json:"created_at"`
}

type AllowedEmailDomain struct {
	ID        uuid.UUID  `json:"id"`
	Domain    string     `json:"domain"` // exact lowercase hostname <= 253 chars
	SchoolID  *uuid.UUID `json:"school_id,omitempty"`
	IsActive  bool       `json:"is_active"`
	CreatedAt time.Time  `json:"created_at"`
}

type ResourceType struct {
	ID          uuid.UUID `json:"id"`
	Name        string    `json:"name"`
	Description *string   `json:"description,omitempty"`
	IsActive    bool      `json:"is_active"`
	CreatedAt   time.Time `json:"created_at"`
}

type Tag struct {
	ID        uuid.UUID `json:"id"`
	Name      string    `json:"name"` // btrim(name), 1..60 chars
	IsActive  bool      `json:"is_active"`
	CreatedAt time.Time `json:"created_at"`
}

type CatalogueRequest struct {
	ID                     uuid.UUID              `json:"id"`
	ResourceID             *uuid.UUID             `json:"resource_id,omitempty"`
	RequesterID            uuid.UUID              `json:"requester_id"`
	RequesterName          string                 `json:"requester_name,omitempty"`
	ProgrammeID            uuid.UUID              `json:"programme_id"`
	ProgrammeName          string                 `json:"programme_name,omitempty"`
	Kind                   CatalogueRequestKind   `json:"kind"`
	ProposedName           string                 `json:"proposed_name"`
	ProposedCode           *string                `json:"proposed_code,omitempty"`
	Details                *string                `json:"details,omitempty"`
	Status                 CatalogueRequestStatus `json:"status"`
	ResolvedCourseID       *uuid.UUID             `json:"resolved_course_id,omitempty"`
	ResolvedInstructorID   *uuid.UUID             `json:"resolved_instructor_id,omitempty"`
	ResolvedTermID         *uuid.UUID             `json:"resolved_term_id,omitempty"`
	ResolvedResourceTypeID *uuid.UUID             `json:"resolved_resource_type_id,omitempty"`
	ReviewedBy             *uuid.UUID             `json:"reviewed_by,omitempty"`
	ReviewedAt             *time.Time             `json:"reviewed_at,omitempty"`
	ReviewReason           *string                `json:"review_reason,omitempty"`
	CreatedAt              time.Time              `json:"created_at"`
}

func NormalizeCourseCode(code string) string
func ValidTermSeason(season string) bool
func ValidCatalogueRequestKind(kind string) bool
func ValidCatalogueRequestStatus(status string) bool
```

## Connections to Other Files
- Reconciled counterpart / alias for DTOs in `services/identity-catalogue/internal/repository/catalogue_repo.go` and `services/identity-catalogue/internal/repository/admin_repo.go`.
- Consumed by `services/identity-catalogue/internal/repository/catalogue.go`, `services/identity-catalogue/internal/service/catalogue.go`, and `services/identity-catalogue/internal/handler/catalogue.go` (or unified `catalogue_repo.go` / `catalogue_service.go`).
- JSON field names match `frontend/src/lib/api/types.ts` and `frontend/src/lib/api/identity.ts`.
- Mirrors schema constraints in `supabase/migrations/20261125000100_create_academic_catalogue.sql`, `20261125000300_create_resource_uploads.sql`, `20261125000400_create_moderation.sql`, and `20261125001100_link_draft_catalogue_requests.sql`.

## Endpoints / Logic Owned
*(Pure domain model & helper package ; owns no HTTP routes directly.)*
- **`NormalizeCourseCode(code string) string`**:
  - Strips ASCII/Unicode whitespace and hyphens (`[[:space:]-]+`) and converts to uppercase (`"CS 330"` / `"cs-330"` -> `"CS330"`), matching PostgreSQL's generated `courses.normalized_code` expression for client-side filter queries (`ListCourses`). Never persisted back to DB (`normalized_code` is `GENERATED ALWAYS AS ... STORED`).
- **`ValidTermSeason` / `ValidCatalogueRequestKind` / `ValidCatalogueRequestStatus`**:
  - Provide deterministic pre-SQL enum validation in services/handlers so invalid values return `422 validation_error` before hitting PostgreSQL `CHECK` constraints.

## DB Tables & Columns Touched
Maps 1-to-1 to the following tables and exact columns (read/written by repositories, not directly in `model`):
- `public.campuses`: `id`, `code`, `name`, `city`, `location`, `is_active`, `created_at`
- `public.schools`: `id`, `campus_id`, `name`, `abbreviation`, `is_active`, `created_at`
- `public.programmes`: `id`, `school_id`, `name`, `duration_years`, `is_active`, `created_at`
- `public.courses`: `id`, `school_id`, `code`, `normalized_code`, `title`, `is_active`, `created_at`
- `public.programme_courses`: `programme_id`, `course_id`, `created_at`
- `public.course_aliases`: `id`, `course_id`, `alias`, `created_at`
- `public.instructors`: `id`, `name`, `description`, `is_active`, `created_at`
- `public.instructor_schools`: `instructor_id`, `school_id`, `created_at`
- `public.terms`: `id`, `season`, `year`, `created_at`
- `public.course_offerings`: `id`, `course_id`, `term_id`, `instructor_id`, `created_at`
- `public.allowed_email_domains`: `id`, `domain`, `school_id`, `is_active`, `created_at`
- `public.resource_types`: `id`, `name`, `description`, `is_active`, `created_at`
- `public.tags`: `id`, `name`, `is_active`, `created_at`
- `public.catalogue_requests`: `id`, `resource_id`, `requester_id`, `programme_id`, `kind`, `proposed_name`, `proposed_code`, `details`, `status`, `resolved_course_id`, `resolved_instructor_id`, `resolved_term_id`, `resolved_resource_type_id`, `reviewed_by`, `reviewed_at`, `review_reason`, `created_at`

## Error Handling
- Pure structs and pure boolean/string helpers return no I/O errors; enum validators return `false` so callers construct structured `422 validation_error` responses (`*db.AppError`).
- Nullable pointer fields (`Location`, `Description`, `TermID`, `InstructorID`, `SchoolID`, `ResourceID`, `ProposedCode`, `Details`, `Resolved*ID`, `ReviewedBy`, `ReviewedAt`, `ReviewReason`) prevent zero-value UUID/string leakage during JSON serialization (`omitempty`).

## Config / Env Vars
- None.

## Test Notes
- Unit tests (`catalogue_model_test.go`):
  - `NormalizeCourseCode` produces `"CS330"` for `"CS 330"`, `"CS-330"`, `" cs--330 "`, and `"cs330"`.
  - `ValidTermSeason` accepts `"Spring"`, `"Summer"`, `"Fall"`, `"Winter"` and rejects `"Autumn"`.
  - `ValidCatalogueRequestKind` accepts `"course"`, `"instructor"`, `"term"`, `"resource_type"` and rejects `"school"`.
  - JSON round-trip test confirms `CourseOffering` serializes `"term_id"` / `"instructor_id"` omitted/null cleanly for `"Not sure"` offerings and `CatalogueRequest` omits unresolved `resolved_*_id` fields.
