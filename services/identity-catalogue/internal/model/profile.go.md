# `services/identity-catalogue/internal/model/profile.go`

## Purpose
Defines Go domain structs, role/residence/support-request enum constants, HTTP payload types, and validation helpers for student profiles, privacy-masked public directory views, role and moderator-scope assignments, support requests, and platform settings (`PROF1-6`, `AUTH4-5`, `MOD1`, `ADM2`, `SEC7`, `20261125000200`, `20261125000900`, `20261125001200`).

**Architectural & Contradiction Reconciliation**:
- **Aligns with `repository/profile_repo.go.md`, `service/profile_service.go.md`, `handler/profile.go.md`, `handler/support.go.md`, and `supabase/migrations/`**:
  - In the consolidated `blueprint/CHECKLIST.md` layout, read/write DTOs (`MyProfile`, `PublicProfile`, `ModeratorScope`, `SupportRequest`) live in `services/identity-catalogue/internal/repository/profile_repo.go` and input DTOs (`UpsertProfileInput`, `CreateSupportRequestInput`) live in `services/identity-catalogue/internal/service/profile_service.go`. If `internal/model/profile.go` is retained as the shared domain model package (`package model`), its field names, types, JSON tags, and validation rules MUST match PostgreSQL and the canonical repository/service contracts below.
- **Fixes 7 contradictions from the earlier thin stub**:
  1. **Exact `public.profiles` column names (`id`, `show_section`, `show_residence`, `batch_self_changes`, `suspended_at`, `suspension_reason`)**: Replaces `UserID`, `SectionPublic`, and `ResidencePublic` with `ID`, `ShowSection`, and `ShowResidence`, and adds `BatchSelfChanges`, `SuspendedAt`, and `SuspensionReason` (nullable `ProgrammeID` and `AdmissionYear` prior to onboarding completion).
  2. **Removes phantom `UploadCount` column on `public.profiles`**: `public.profiles` has no `upload_count` column. Published contribution totals (`PublishedResourceCount`) and helpful vote totals (`HelpfulVoteTotal`) are aggregated dynamically from `public.resources` (`status = 'published'`) and `public.helpful_votes` in `PublicProfile` (`PROF6`).
  3. **Fixes `display_name`, `admission_year`, and `residence` validation bounds**: `public.profiles` enforces `length(btrim(display_name)) BETWEEN 1 AND 120` (not `2..80`), `admission_year BETWEEN 1900 AND 9999` (service bounds `1900..currentYear+1`, not `2000..2100`), `section` `1..30` chars, and `residence IN ('hostellite', 'day_scholar')`.
  4. **Replaces `CreateProfileRequest`/`UpdateProfileRequest` with canonical `UpsertProfileInput` & `ChangeOwnBatchRequest`**: Matches `PUT /api/v1/me/profile` (`UpsertMe`) and `POST /api/v1/me/batch` (`ChangeOwnBatch`) in `handler/profile.go.md`.
  5. **Canonical role codes (`'student' | 'moderator' | 'administrator'`)**: Matches `public.roles.code` (`20261125000200`) rather than capitalized `'Student'` or `'Admin'`.
  6. **Adds `SupportRequest` (`20261125000900`, `20261125001200`) replacing legacy `batch_change_requests`**: Models `category IN ('batch_correction', 'account_issue', 'feedback', 'other')`, `requested_year` parity (`(category = 'batch_correction') = (requested_year IS NOT NULL)`), `reason` (student text), `review_reason` (admin decision text), `ModeratorScope`, and `PlatformSettings`.
  7. **Nullable `YearTag` (`*string`)**: `public.profile_directory.year_tag` evaluates to `NULL` until both `programme_id` and `admission_year` are set; values are `'Freshie'`, `'Sophomore'`, `'Junior'`, `'Year 4'`, `'Senior (OG)'`, or `'Alumni'`.

## Imports
- `strings`
- `time`
- `github.com/google/uuid`

## Exports
```go
package model

type RoleCode string

const (
	RoleStudent       RoleCode = "student"
	RoleModerator     RoleCode = "moderator"
	RoleAdministrator RoleCode = "administrator"
)

type ResidenceType string

const (
	ResidenceHostellite ResidenceType = "hostellite"
	ResidenceDayScholar ResidenceType = "day_scholar"
)

type SupportCategory string

const (
	SupportBatchCorrection SupportCategory = "batch_correction"
	SupportAccountIssue    SupportCategory = "account_issue"
	SupportFeedback        SupportCategory = "feedback"
	SupportOther           SupportCategory = "other"
)

type SupportStatus string

const (
	SupportStatusPending  SupportStatus = "pending"
	SupportStatusApproved SupportStatus = "approved"
	SupportStatusRejected SupportStatus = "rejected"
)

// Profile mirrors public.profiles in 20261125000200_create_users_and_roles.sql.
type Profile struct {
	ID               uuid.UUID      `json:"id"`
	DisplayName      string         `json:"display_name"`
	ProgrammeID      *uuid.UUID     `json:"programme_id,omitempty"`
	AdmissionYear    *int16         `json:"admission_year,omitempty"`
	Section          *string        `json:"section,omitempty"`
	Residence        *ResidenceType `json:"residence,omitempty"`
	ShowSection      bool           `json:"show_section"`
	ShowResidence    bool           `json:"show_residence"`
	BatchSelfChanges int16          `json:"batch_self_changes"`
	SuspendedAt      *time.Time     `json:"suspended_at,omitempty"`
	SuspensionReason *string        `json:"suspension_reason,omitempty"`
	CreatedAt        time.Time      `json:"created_at"`
	UpdatedAt        time.Time      `json:"updated_at"`
}

// ModeratorScope mirrors public.moderator_scopes.
type ModeratorScope struct {
	UserID        uuid.UUID `json:"user_id,omitempty"`
	RoleCode      RoleCode  `json:"role_code,omitempty"` // always "moderator"
	ProgrammeID   uuid.UUID `json:"programme_id"`
	ProgrammeName string    `json:"programme_name,omitempty"`
	AdmissionYear int16     `json:"admission_year"`
	AssignedBy    uuid.UUID `json:"assigned_by,omitempty"`
	AssignedAt    time.Time `json:"assigned_at"`
}

// UserRole mirrors public.user_roles.
type UserRole struct {
	UserID    uuid.UUID  `json:"user_id"`
	RoleCode  RoleCode   `json:"role_code"`
	GrantedBy *uuid.UUID `json:"granted_by,omitempty"`
	GrantedAt time.Time  `json:"granted_at"`
}

// MyProfile represents private caller state returned by GET/PUT /api/v1/me/profile and POST /api/v1/me/batch.
type MyProfile struct {
	ID                uuid.UUID        `json:"id"`
	Email             string           `json:"email"`
	EmailVerified     bool             `json:"email_verified"`
	HasProfile        bool             `json:"has_profile"`
	IsProfileComplete bool             `json:"is_profile_complete"`
	DisplayName       string           `json:"display_name"`
	CampusID          *uuid.UUID       `json:"campus_id,omitempty"`
	CampusCode        *string          `json:"campus_code,omitempty"`
	CampusName        *string          `json:"campus_name,omitempty"`
	SchoolID          *uuid.UUID       `json:"school_id,omitempty"`
	SchoolAbbr        *string          `json:"school_abbreviation,omitempty"`
	SchoolName        *string          `json:"school_name,omitempty"`
	ProgrammeID       *uuid.UUID       `json:"programme_id,omitempty"`
	ProgrammeName     *string          `json:"programme_name,omitempty"`
	AdmissionYear     *int16           `json:"admission_year,omitempty"`
	YearTag           *string          `json:"year_tag,omitempty"`
	Section           *string          `json:"section,omitempty"`
	Residence         *ResidenceType   `json:"residence,omitempty"`
	ShowSection       bool             `json:"show_section"`
	ShowResidence     bool             `json:"show_residence"`
	BatchSelfChanges  int16            `json:"batch_self_changes"`
	IsSuspended       bool             `json:"is_suspended"`
	SuspendedAt       *time.Time       `json:"suspended_at,omitempty"`
	SuspensionReason  *string          `json:"suspension_reason,omitempty"`
	Roles             []string         `json:"roles"`
	ModeratorScopes   []ModeratorScope `json:"moderator_scopes,omitempty"`
	CreatedAt         *time.Time       `json:"created_at,omitempty"`
	UpdatedAt         *time.Time       `json:"updated_at,omitempty"`
}

// PublicProfile represents privacy-masked profile_directory + PROF6 counts returned by GET /api/v1/users/{id}.
type PublicProfile struct {
	ID                     uuid.UUID      `json:"id"`
	DisplayName            string         `json:"display_name"`
	CampusID               *uuid.UUID     `json:"campus_id,omitempty"`
	CampusCode             *string        `json:"campus_code,omitempty"`
	SchoolID               *uuid.UUID     `json:"school_id,omitempty"`
	SchoolAbbr             *string        `json:"school_abbreviation,omitempty"`
	ProgrammeID            *uuid.UUID     `json:"programme_id,omitempty"`
	ProgrammeName          *string        `json:"programme_name,omitempty"`
	AdmissionYear          *int16         `json:"admission_year,omitempty"`
	YearTag                *string        `json:"year_tag,omitempty"`
	Section                *string        `json:"section,omitempty"`   // masked unless show_section = true
	Residence              *ResidenceType `json:"residence,omitempty"` // masked unless show_residence = true
	PublishedResourceCount int64          `json:"published_resource_count"`
	HelpfulVoteTotal       int64          `json:"helpful_vote_total"`
}

type UpsertProfileInput struct {
	DisplayName   string     `json:"display_name"`
	ProgrammeID   *uuid.UUID `json:"programme_id,omitempty"`
	AdmissionYear *int16     `json:"admission_year,omitempty"`
	Section       *string    `json:"section,omitempty"`
	Residence     *string    `json:"residence,omitempty"`
	ShowSection   bool       `json:"show_section"`
	ShowResidence bool       `json:"show_residence"`
}

type ChangeOwnBatchRequest struct {
	AdmissionYear int16 `json:"admission_year"`
}

// SupportRequest mirrors public.support_requests (renamed from batch_change_requests in 20261125000900).
type SupportRequest struct {
	ID            uuid.UUID       `json:"id"`
	UserID        uuid.UUID       `json:"user_id"`
	Category      SupportCategory `json:"category"`
	RequestedYear *int16          `json:"requested_year,omitempty"`
	Reason        string          `json:"reason"`
	Status        SupportStatus   `json:"status"`
	ReviewedBy    *uuid.UUID      `json:"reviewed_by,omitempty"`
	ReviewReason  *string         `json:"review_reason,omitempty"`
	ReviewedAt    *time.Time      `json:"reviewed_at,omitempty"`
	CreatedAt     time.Time       `json:"created_at"`
}

type CreateSupportRequestInput struct {
	Category      string `json:"category"`
	RequestedYear *int16 `json:"requested_year,omitempty"`
	Reason        string `json:"reason"`
}

// PlatformSettings mirrors public.platform_settings singleton row.
type PlatformSettings struct {
	Singleton                 bool      `json:"singleton"`
	AcademicYearStartMonth    int16     `json:"academic_year_start_month"`
	UploadTimezone            string    `json:"upload_timezone"`
	DailyUploadLimit          int32     `json:"daily_upload_limit"`
	ReportHideThreshold       int32     `json:"report_hide_threshold"`
	ModerationEscalationHours int32     `json:"moderation_escalation_hours"`
	UpdatedAt                 time.Time `json:"updated_at"`
}

func ValidRoleCode(code string) bool
func ValidResidence(residence string) bool
func ValidSupportCategory(category string) bool
func (p PublicProfile) MaskPrivateEmailCheck() bool // compile-time / design guard: PublicProfile never holds Email
```

## Connections to Other Files
- Reconciled counterpart / alias for DTOs in `services/identity-catalogue/internal/repository/profile_repo.go` and `services/identity-catalogue/internal/service/profile_service.go`.
- Consumed by `services/identity-catalogue/internal/repository/profile.go`, `services/identity-catalogue/internal/service/profile.go`, `services/identity-catalogue/internal/handler/profile.go`, and `services/identity-catalogue/internal/handler/support.go`.
- Aligns `RoleCode` and `Profile` completeness semantics with `middleware.Actor` in `services/pkg/middleware/auth.go`.
- JSON shapes match `frontend/src/lib/api/types.ts` and `frontend/src/lib/api/identity.ts`.
- Mirrors `supabase/migrations/20261125000200_create_users_and_roles.sql`, `20261125000900_generalize_support_requests.sql`, and `20261125001200_fix_support_review_reason.sql`.

## Endpoints / Logic Owned
*(Pure domain model package — owns no HTTP routes directly.)*
- **Privacy & Computed Field Invariants**:
  - `PublicProfile` intentionally omits `Email`, `SuspendedAt`, `SuspensionReason`, `BatchSelfChanges`, `ShowSection`, and `ShowResidence`, guaranteeing private fields never serialize onto `/api/v1/users/{id}` (`SEC7`, `PROF3`).
  - `YearTag` is computed strictly in PostgreSQL (`public.profile_directory` using `platform_settings.academic_year_start_month = 9`, `upload_timezone = 'Asia/Karachi'`, `'Year 4'` before `'Senior (OG)'` on 5-year programmes); Go never recomputes it locally.
- **Enum Validators (`ValidRoleCode`, `ValidResidence`, `ValidSupportCategory`)**:
  - Normalize/validate enum values before repository SQL calls so malformed client strings return `422 validation_error` cleanly.

## DB Tables & Columns Touched
Maps 1-to-1 to the following tables, views, and exact columns:
- `public.profiles`: `id`, `display_name`, `programme_id`, `admission_year`, `section`, `residence`, `show_section`, `show_residence`, `batch_self_changes`, `suspended_at`, `suspension_reason`, `created_at`, `updated_at`
- `public.profile_directory` (view): `id`, `display_name`, `programme_id`, `school_id`, `campus_id`, `admission_year`, `section`, `residence`, `year_tag`
- `public.roles`: `code`, `description`
- `public.user_roles`: `user_id`, `role_code`, `granted_by`, `granted_at`
- `public.moderator_scopes`: `user_id`, `role_code`, `programme_id`, `admission_year`, `assigned_by`, `assigned_at`
- `public.support_requests`: `id`, `user_id`, `category`, `requested_year`, `reason`, `status`, `reviewed_by`, `review_reason`, `reviewed_at`, `created_at`
- `public.platform_settings`: `singleton`, `academic_year_start_month`, `upload_timezone`, `daily_upload_limit`, `report_hide_threshold`, `moderation_escalation_hours`, `updated_at`
- `auth.users` (`id`, `email`, `email_confirmed_at` — mapped into `MyProfile.Email` / `MyProfile.EmailVerified` only; never placed on `PublicProfile`).

## Error Handling
- Pure structs and predicate functions return no errors; callers convert `false` enum checks into `*db.AppError` (`422 validation_error`).
- Nil `Roles` slices on `MyProfile` are initialized to `[]string{}` before JSON encoding so frontend callers never receive `null`.

## Config / Env Vars
- None.

## Test Notes
- Unit tests (`profile_model_test.go`):
  - `ValidRoleCode` accepts `"student"`, `"moderator"`, `"administrator"` and rejects `"Admin"` / `"Student"`.
  - `ValidResidence` accepts `"hostellite"` and `"day_scholar"` and rejects `"off_campus"`.
  - `ValidSupportCategory` accepts `"batch_correction"`, `"account_issue"`, `"feedback"`, `"other"` and rejects `"batch_change"`.
  - JSON serialization test confirms `PublicProfile` never emits an `"email"` key and omits `"section"` / `"residence"` when `nil`.
