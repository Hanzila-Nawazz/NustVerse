# `services/identity-catalogue/internal/repository/profile_repo.go`

## Purpose
Encapsulates all PostgreSQL reads and writes for student profiles, privacy-aware public profile directory views, computed year tags, one-time batch self-correction, public contribution/helpful counts, and student support requests (`PROF1-6`, `SEC7`, `MOD1`, `20261125000100`, `20261125000200`, `20261125000900`). Enforces parameterized SQL via `db.Pool` and translates database constraints and `app_private.*` exceptions into domain `*db.AppError` values.

## Imports
- `context`
- `errors`
- `net/http`
- `time`
- `github.com/google/uuid`
- `github.com/jackc/pgx/v5`
- `github.com/nustverse/nustverse/services/pkg/db`

## Exports
```go
package repository

type ModeratorScope struct {
	ProgrammeID   uuid.UUID `json:"programme_id"`
	ProgrammeName string    `json:"programme_name"`
	AdmissionYear int16     `json:"admission_year"`
	AssignedAt    time.Time `json:"assigned_at"`
}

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
	Residence         *string          `json:"residence,omitempty"`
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

type PublicProfile struct {
	ID                     uuid.UUID  `json:"id"`
	DisplayName            string     `json:"display_name"`
	CampusID               *uuid.UUID `json:"campus_id,omitempty"`
	CampusCode             *string    `json:"campus_code,omitempty"`
	SchoolID               *uuid.UUID `json:"school_id,omitempty"`
	SchoolAbbr             *string    `json:"school_abbreviation,omitempty"`
	ProgrammeID            *uuid.UUID `json:"programme_id,omitempty"`
	ProgrammeName          *string    `json:"programme_name,omitempty"`
	AdmissionYear          *int16     `json:"admission_year,omitempty"`
	YearTag                *string    `json:"year_tag,omitempty"`
	Section                *string    `json:"section,omitempty"`
	Residence              *string    `json:"residence,omitempty"`
	PublishedResourceCount int64      `json:"published_resource_count"`
	HelpfulVoteTotal       int64      `json:"helpful_vote_total"`
}

type UpsertProfileParams struct {
	UserID        uuid.UUID
	DisplayName   string
	ProgrammeID   *uuid.UUID
	AdmissionYear *int16
	Section       *string
	Residence     *string
	ShowSection   bool
	ShowResidence bool
}

type SupportRequest struct {
	ID            uuid.UUID  `json:"id"`
	UserID        uuid.UUID  `json:"user_id"`
	Category      string     `json:"category"` // "batch_correction" | "account_issue" | "feedback" | "other"
	RequestedYear *int16     `json:"requested_year,omitempty"`
	Reason        string     `json:"reason"`
	Status        string     `json:"status"` // "pending" | "approved" | "rejected"
	ReviewedBy    *uuid.UUID `json:"reviewed_by,omitempty"`
	ReviewReason  *string    `json:"review_reason,omitempty"`
	ReviewedAt    *time.Time `json:"reviewed_at,omitempty"`
	CreatedAt     time.Time  `json:"created_at"`
}

type CreateSupportRequestParams struct {
	UserID        uuid.UUID
	Category      string
	RequestedYear *int16
	Reason        string
}

type ProfileRepository interface {
	GetMyProfile(ctx context.Context, userID uuid.UUID) (MyProfile, error)
	UpsertOwnProfile(ctx context.Context, params UpsertProfileParams) (MyProfile, error)
	ChangeOwnBatch(ctx context.Context, actorID uuid.UUID, newYear int16) error
	GetPublicProfile(ctx context.Context, targetUserID uuid.UUID) (PublicProfile, error)
	CreateSupportRequest(ctx context.Context, params CreateSupportRequestParams) (SupportRequest, error)
	ListSupportRequestsByUser(ctx context.Context, userID uuid.UUID, limit, offset int) ([]SupportRequest, int64, error)
}

type ProfileRepo struct {
	pool *db.Pool
}

func NewProfileRepo(pool *db.Pool) *ProfileRepo
func (r *ProfileRepo) GetMyProfile(ctx context.Context, userID uuid.UUID) (MyProfile, error)
func (r *ProfileRepo) UpsertOwnProfile(ctx context.Context, params UpsertProfileParams) (MyProfile, error)
func (r *ProfileRepo) ChangeOwnBatch(ctx context.Context, actorID uuid.UUID, newYear int16) error
func (r *ProfileRepo) GetPublicProfile(ctx context.Context, targetUserID uuid.UUID) (PublicProfile, error)
func (r *ProfileRepo) CreateSupportRequest(ctx context.Context, params CreateSupportRequestParams) (SupportRequest, error)
func (r *ProfileRepo) ListSupportRequestsByUser(ctx context.Context, userID uuid.UUID, limit, offset int) ([]SupportRequest, int64, error)
```

## Connections to Other Files
- Uses `db.Pool` (`WithReadTx`, `WithTx`, `MapPGError`) from `services/pkg/db/postgres.go`.
- Consumed by `services/identity-catalogue/internal/service/profile_service.go` (and `ModeratorScope` / `SupportRequest` types are reused by `services/identity-catalogue/internal/repository/admin_repo.go`).
- Constructed in `services/identity-catalogue/cmd/server/main.go`.
- `ProfileRepository` interface enables pure unit testing in `profile_service_test.go` without a live database.

## Endpoints / Logic Owned
*(Repository layer — exposes no HTTP routes directly.)*

- **`GetMyProfile`**:
  - Runs inside `WithReadTx`.
  - Queries `auth.users u` (`id`, `email`, `email_confirmed_at IS NOT NULL`) left-joined with `public.profiles p`, `public.profile_directory pd` (for computed `year_tag`), `public.programmes pr`, `public.schools s`, and `public.campuses c` (`WHERE u.id = $1`). Returns `404 not_found` (`pgx.ErrNoRows`) if `u.id` does not exist.
  - When `p.id IS NULL` (pre-onboarding user): returns `HasProfile = false`, `IsProfileComplete = false`, empty non-nil `Roles = []string{}`, `DisplayName = ""`.
  - When `p.id IS NOT NULL`: sets `HasProfile = true`, `IsProfileComplete = (p.programme_id != nil && p.admission_year != nil)`, `IsSuspended = (p.suspended_at != nil)`, and selects raw `p.section`, `p.residence`, `p.show_section`, `p.show_residence`, `p.batch_self_changes`, `p.suspended_at`, `p.suspension_reason`, `p.created_at`, `p.updated_at` alongside `pd.year_tag`.
  - Loads `public.user_roles` (`ORDER BY role_code ASC`) and `public.moderator_scopes` joined with `public.programmes.name` (`ORDER BY pr.name ASC, ms.admission_year DESC`).
- **`UpsertOwnProfile` (`PROF1-3`, `AUTH4`)**:
  - Runs inside `WithTx`.
  - Verifies `auth.users` row exists and `email_confirmed_at IS NOT NULL` (`403 email_not_verified` if unconfirmed).
  - Locks `public.profiles` row (`SELECT ... FROM public.profiles WHERE id = $1 FOR UPDATE`) if present; rejects if `p.suspended_at IS NOT NULL` (`403 account_suspended`).
  - Validates any supplied `params.ProgrammeID` is active across the full hierarchy (`EXISTS (SELECT 1 FROM public.programmes pr JOIN public.schools s ON s.id = pr.school_id JOIN public.campuses c ON c.id = s.campus_id WHERE pr.id = $1 AND pr.is_active AND s.is_active AND c.is_active)`), returning `422 validation_error` otherwise.
  - If `profiles` row does NOT exist: requires non-nil `ProgrammeID` and `AdmissionYear`, inserts into `public.profiles` (trigger `profiles_student_role` automatically inserts `'student'` into `public.user_roles`).
  - If `profiles` row ALREADY exists:
    - Updates `display_name`, `section`, `residence`, `show_section`, `show_residence` (trigger `profiles_touch` updates `updated_at`).
    - Allows setting `programme_id` / `admission_year` ONLY when the existing column is `NULL` (finishing partial onboarding).
    - Rejects changing an already-set `programme_id` (`409 conflict` `"Programme changes require administrator support"`) or already-set `admission_year` (`409 conflict` `"Use batch self-correction or submit a support request to change your admission year"`).
  - Commits and returns fresh `GetMyProfile` state.
- **`ChangeOwnBatch` (`PROF4`)**:
  - Runs inside `WithTx`; executes `SELECT app_private.change_own_batch($1, $2)` (`20261125000200`).
  - Enforces verified complete unsuspended student (`42501`), max 1 self-change (`batch_self_changes`), and atomic increment (`0 -> 1`).
- **`GetPublicProfile` (`PROF3`, `PROF6`, `SEC7`)**:
  - Runs inside `WithReadTx`.
  - Queries `public.profile_directory pd` joined with `public.profiles p`, `public.programmes pr`, `public.schools s`, and `public.campuses c` (`WHERE pd.id = $1 AND p.suspended_at IS NULL AND p.programme_id IS NOT NULL AND p.admission_year IS NOT NULL`). Returns `404 not_found` for non-existent, incomplete, or suspended users.
  - Relies on `profile_directory` to mask `section` (`show_section`) and `residence` (`show_residence`) and compute `year_tag` (`Freshie`, `Sophomore`, `Junior`, `Year 4`, `Senior (OG)`, `Alumni`, using September academic rollover and `programmes.duration_years`). Never selects `auth.users.email` (`SEC7`).
  - Computes `published_resource_count` (`SELECT count(*) FROM public.resources WHERE uploader_id = $1 AND status = 'published'`) and `helpful_vote_total` (`SELECT count(*) FROM public.helpful_votes hv JOIN public.resources r ON r.id = hv.resource_id WHERE r.uploader_id = $1 AND r.status = 'published'`) (`PROF6`).
- **`CreateSupportRequest` (`PROF5`, `20261125000900`)**:
  - Runs inside `WithTx`.
  - Inserts into `public.support_requests (user_id, category, requested_year, reason)` returning `id, user_id, category, requested_year, reason, status, reviewed_by, review_reason, reviewed_at, created_at`.
  - Requires `public.profiles` row to exist (`user_id` FK). Allows suspended users to insert `"account_issue"` appeals.
- **`ListSupportRequestsByUser` (`PROF5`)**:
  - Runs inside `WithReadTx`; executes `count(*)` and `SELECT ... FROM public.support_requests WHERE user_id = $1 ORDER BY created_at DESC, id DESC LIMIT $2 OFFSET $3`. Normalizes nil slice to `[]SupportRequest{}`.

## DB Tables & Columns Touched
- `auth.users`: `id`, `email`, `email_confirmed_at` (read only in `GetMyProfile` and `UpsertOwnProfile` verification check; never exposed in `GetPublicProfile`)
- `public.profiles`: `id`, `display_name`, `programme_id`, `admission_year`, `section`, `residence`, `show_section`, `show_residence`, `batch_self_changes`, `suspended_at`, `suspension_reason`, `created_at`, `updated_at`
- `public.profile_directory` view: `id`, `display_name`, `programme_id`, `school_id`, `campus_id`, `admission_year`, `section`, `residence`, `year_tag`
- `public.programmes` (`id`, `school_id`, `name`, `duration_years`, `is_active`), `public.schools` (`id`, `campus_id`, `name`, `abbreviation`, `is_active`), `public.campuses` (`id`, `code`, `name`, `is_active`)
- `public.user_roles` (`user_id`, `role_code`), `public.moderator_scopes` (`user_id`, `programme_id`, `admission_year`, `assigned_at`)
- `public.resources` (`id`, `uploader_id`, `status`), `public.helpful_votes` (`user_id`, `resource_id`)
- `public.support_requests`: `id`, `user_id`, `category`, `requested_year`, `reason`, `status`, `reviewed_by`, `review_reason`, `reviewed_at`, `created_at`
- SQL function: `app_private.change_own_batch(uuid, smallint)`.

## Error Handling
- Maps all PostgreSQL errors through `db.MapPGError(err)`:
  - `pgx.ErrNoRows` / `P0002` -> `404 not_found`.
  - `support_requests_pending_batch_key` (`23505`) -> `409 conflict` (`"A batch correction request is already pending review"`).
  - `support_requests_year_check` / `support_requests_category_check` / `profiles_*_check` (`23514`) or `23503` -> `422 validation_error`.
  - `42501` (`"Verified complete profile required"`) -> `403 forbidden`.
  - `P0001` (`"Further batch changes require administrator approval"`) -> `409 conflict`.

## Config / Env Vars
- None directly; uses `*db.Pool` configured by `services/identity-catalogue/cmd/server/main.go`.

## Test Notes
- Integration tests (`profile_repo_test.go`) against disposable PostgreSQL 17.12 (`supabase/migrations/20261125000100`–`20261125001200`):
  - `UpsertOwnProfile` rejects unconfirmed `auth.users` (`403`), rejects inactive programme/school (`422`), inserts profile, triggers automatic `'student'` role in `public.user_roles`, and rejects changing `programme_id` on subsequent update (`409`).
  - `ChangeOwnBatch` succeeds once (`batch_self_changes` goes `0 -> 1`) and returns `409` on second attempt.
  - `GetPublicProfile` omits `email`, masks `section`/`residence` when `show_section = false` / `show_residence = false`, returns `404` for suspended/incomplete users, computes `year_tag` accurately for 4-year and 5-year programmes (`Year 4` before `Senior (OG)`), and counts only `status = 'published'` resources and their `helpful_votes`.
  - `CreateSupportRequest` prevents a second simultaneous pending `batch_correction` (`409`) while allowing concurrent `account_issue` or `feedback` requests, including for suspended users.
