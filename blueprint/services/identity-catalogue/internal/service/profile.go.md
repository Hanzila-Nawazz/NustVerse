# Blueprint: `services/identity-catalogue/internal/service/profile.go`

## Purpose

Business-logic layer for **user profile management** in the identity-catalogue service.
Sits between the HTTP handler (`services/identity-catalogue/internal/handler/profile.go`)
and the database repository (`services/identity-catalogue/internal/repository/profile.go`),
enforcing the PROF1–6, AUTH5, and SEC requirements before any data is written to the
`profiles`, `user_roles`, `moderator_scopes`, and `support_requests` tables.

Responsibilities:
- **Create / complete profile** after Supabase Auth email verification (AUTH4). The
  handler is called by the identity-catalogue's `/hooks/on-email-verified` route which
  Supabase Auth POSTs to on confirmation. Campus, school, and campus are derived from
  the chosen programme; they are NOT stored as separate profile columns (PROF1–3).
- **Read profile** (own and public directory entry), including the computed `year_tag`
  from the `profile_directory` view.
- **Update profile metadata**: display name, section, residence, visibility flags
  (PROF4–5). File replacement, role changes, and suspension are handled by other services
  or admin handlers.
- **Self-correct admission year** (PROF5): delegates to `app_private.change_own_batch`
  via the repository. Limited to one self-correction; subsequent corrections require an
  administrator support request (`support_requests` table, category `batch_correction`).
- **Submit support request** (batch correction or other categories after migration
  `20261125000900_generalize_support_requests.sql`).
- **Mark profile complete** in Supabase Auth `user_metadata` by calling the Supabase
  Admin API, so the Next.js middleware (`frontend/middleware.ts`) can read
  `user_metadata.profile_complete` without querying the DB.

---

## Package

```go
package service
```

---

## Imports

```go
import (
    "context"
    "errors"
    "fmt"

    "github.com/nustverse/identity-catalogue/internal/model"      // model/profile.go
    "github.com/nustverse/identity-catalogue/internal/repository" // repository/profile.go
    "github.com/nustverse/services/pkg/errors" as pkgerr          // services/pkg/errors/errors.go
)
```

---

## Exports

### Service type

```go
// ProfileService implements all profile-related business logic.
type ProfileService struct {
    repo        ProfileRepository       // internal/repository/profile.go
    supabaseAdmin SupabaseAdminClient   // thin wrapper around Supabase Admin API
    logger      *slog.Logger
}

// ProfileRepository is the data-access interface the service depends on.
// Implemented by internal/repository/profile.go.
type ProfileRepository interface {
    // GetByID returns the full profile row for the given user UUID.
    GetByID(ctx context.Context, userID string) (*model.Profile, error)

    // GetDirectoryEntry returns the public profile_directory view row,
    // including the computed year_tag, for the given user UUID.
    // Returns pkgerr.ErrNotFound if the profile does not exist.
    GetDirectoryEntry(ctx context.Context, userID string) (*model.ProfileDirectoryEntry, error)

    // Create inserts a new profiles row linked to auth.users.
    // Returns pkgerr.ErrConflict if the profile already exists.
    Create(ctx context.Context, p *model.CreateProfileInput) error

    // Update applies display_name, section, residence, show_section, show_residence.
    // Does NOT change programme_id or admission_year (use ChangeBatch for that).
    Update(ctx context.Context, userID string, p *model.UpdateProfileInput) error

    // ChangeBatch calls app_private.change_own_batch(actor_id, new_year).
    // Returns pkgerr.ErrForbidden if the student has already used their self-change.
    ChangeBatch(ctx context.Context, userID string, newYear int) error

    // CreateSupportRequest inserts a row into support_requests.
    CreateSupportRequest(ctx context.Context, userID string, req *model.SupportRequestInput) (string, error)
}

// SupabaseAdminClient patches user_metadata via the Supabase Auth Admin API.
type SupabaseAdminClient interface {
    SetUserMetadata(ctx context.Context, userID string, metadata map[string]any) error
}

// NewProfileService wires dependencies.
func NewProfileService(
    repo ProfileRepository,
    adminClient SupabaseAdminClient,
    logger *slog.Logger,
) *ProfileService
```

### Methods

```go
// CompleteProfile creates the profiles row after email confirmation (AUTH4, PROF1–3).
// Validates that programme_id exists and that admission_year is in a plausible range.
// On success, calls SupabaseAdminClient.SetUserMetadata to set profile_complete = true,
// enabling the Next.js middleware to redirect to /dashboard.
//
// Errors:
//   - pkgerr.ErrConflict  if profile already exists (idempotent hook retry)
//   - pkgerr.ErrNotFound  if programme_id does not reference a valid programme
//   - pkgerr.ErrValidation if required fields (display_name, programme_id,
//     admission_year) are missing or out of range
func (s *ProfileService) CompleteProfile(
    ctx context.Context,
    userID string,
    input *model.CreateProfileInput,
) error

// GetProfile returns the full own profile (all fields including sensitive ones).
// Callers must ensure userID == authenticated user's ID (enforced in the handler).
func (s *ProfileService) GetProfile(
    ctx context.Context,
    userID string,
) (*model.Profile, error)

// GetPublicProfile returns the profile_directory view row (privacy-filtered).
// Accessible to any authenticated user.
func (s *ProfileService) GetPublicProfile(
    ctx context.Context,
    targetUserID string,
) (*model.ProfileDirectoryEntry, error)

// UpdateProfile applies metadata changes for the authenticated owner.
// display_name must be 1–120 chars (PROF1); section and residence are optional (PROF4–5).
func (s *ProfileService) UpdateProfile(
    ctx context.Context,
    userID string,
    input *model.UpdateProfileInput,
) error

// ChangeBatch changes the authenticated user's admission_year once (PROF5).
// After the first self-change the student must use a support request.
// Delegates to app_private.change_own_batch via the repository.
func (s *ProfileService) ChangeBatch(
    ctx context.Context,
    userID string,
    newYear int,
) error

// SubmitSupportRequest creates a support_requests row (PROF5 follow-up, batch correction,
// account issues, feedback, or other — categories per migration 20261125000900).
// Returns the new request UUID.
//
// Errors:
//   - pkgerr.ErrConflict if a pending batch_correction request already exists
//     (unique index support_requests_pending_batch_key enforced in DB)
//   - pkgerr.ErrValidation if category or reason is invalid
func (s *ProfileService) SubmitSupportRequest(
    ctx context.Context,
    userID string,
    input *model.SupportRequestInput,
) (string, error)
```

---

## Validation rules (enforced in service layer)

| Field | Rule | Requirement |
|---|---|---|
| `display_name` | 1–120 chars after trim | PROF1; also enforced by DB CHECK |
| `programme_id` | Must reference a row in `programmes` | PROF2 |
| `admission_year` | 1900–9999 (DB CHECK); must not be in the future by >1 year | PROF2 |
| `section` | 1–30 chars if provided | PROF4; DB CHECK |
| `residence` | `'hostellite'` or `'day_scholar'` if provided | PROF4; DB CHECK |
| `batch_self_changes` | ≤ 1 self-correction; subsequent require admin | PROF5 |
| `support_requests.category` | One of `batch_correction`, `account_issue`, `feedback`, `other` | migration 20261125000900 |
| `support_requests.requested_year` | Required and valid when `category = batch_correction` | migration 20261125000900 |

---

## Connections to other files

| File | Relationship |
|---|---|
| `services/identity-catalogue/internal/handler/profile.go` | HTTP handler; calls service methods and maps errors to HTTP codes |
| `services/identity-catalogue/internal/repository/profile.go` | Implements `ProfileRepository`; queries `profiles`, `profile_directory`, `support_requests` |
| `services/identity-catalogue/internal/model/profile.go` | `Profile`, `ProfileDirectoryEntry`, `CreateProfileInput`, `UpdateProfileInput`, `SupportRequestInput` |
| `services/identity-catalogue/cmd/main.go` / `cmd/server/main.go` | Wires `NewProfileService` with concrete repo and Supabase admin client |
| `services/pkg/errors/errors.go` | Sentinel errors (`ErrNotFound`, `ErrConflict`, `ErrForbidden`, `ErrValidation`) mapped to HTTP codes by the handler |
| `services/identity-catalogue/internal/service/support.go` | Sibling service for admin-side support request review (`app_private.review_support_request`) |
| `services/identity-catalogue/internal/router/router.go` | Registers `/profiles/*` routes against the handler |
| `services/identity-catalogue/go.mod` | Module: `github.com/nustverse/identity-catalogue` |
| `frontend/middleware.ts` | Reads `user_metadata.profile_complete` set by this service's `CompleteProfile` |

---

## Endpoints / HTTP

The service layer itself owns no HTTP routes. The handler layer wires these:

| Method | Path | Service method called |
|---|---|---|
| `POST` | `/profiles` | `CompleteProfile` |
| `GET` | `/profiles/me` | `GetProfile` |
| `PATCH` | `/profiles/me` | `UpdateProfile` |
| `PATCH` | `/profiles/me/batch` | `ChangeBatch` |
| `POST` | `/profiles/me/support-requests` | `SubmitSupportRequest` |
| `GET` | `/profiles/:id` | `GetPublicProfile` |

---

## DB tables / columns touched

| Table | Columns | Operation |
|---|---|---|
| `profiles` | `id`, `display_name`, `programme_id`, `admission_year`, `section`, `residence`, `show_section`, `show_residence`, `batch_self_changes`, `created_at`, `updated_at` | SELECT, INSERT, UPDATE |
| `profile_directory` (view) | all columns including computed `year_tag` | SELECT |
| `support_requests` | `id`, `user_id`, `category`, `requested_year`, `reason`, `status`, `created_at` | INSERT |
| `programmes` | `id` | SELECT (existence check for `programme_id`) |
| `user_roles` | `user_id`, `role_code` | SELECT (read by `app_private.assign_student_role` trigger on INSERT into `profiles`) |

(All via service-role pool; RLS bypassed at connection level as approved.)

---

## Error handling

| Scenario | Service error | HTTP code (handler maps) |
|---|---|---|
| Profile already exists | `pkgerr.ErrConflict` | 409 Conflict |
| programme_id not found | `pkgerr.ErrNotFound` | 422 Unprocessable Entity |
| Validation failure (name too long, etc.) | `pkgerr.ErrValidation` | 422 |
| Batch self-change already used | `pkgerr.ErrForbidden` (from DB) | 403 Forbidden |
| Pending batch_correction request exists | `pkgerr.ErrConflict` (DB unique index) | 409 |
| Supabase Admin API unreachable | wrapped error; logged; profile row still created | 500 Internal Server Error |
| DB unreachable | wrapped error | 500 |

> [!NOTE]
> When `SetUserMetadata` fails after a successful `profiles` INSERT, the service logs
> the error and returns 500. The calling Supabase Auth hook should retry; on retry the
> `Create` call returns `ErrConflict` (profile exists), the service skips the INSERT,
> and retries `SetUserMetadata` only. This makes `CompleteProfile` effectively idempotent.

---

## Config / env vars

The service reads no env vars directly. It receives its dependencies (repo, Supabase admin
client) from the caller (`cmd/main.go`) via constructor injection. The admin client is
configured with `SUPABASE_SERVICE_ROLE_KEY` and `NEXT_PUBLIC_SUPABASE_URL` read by
`cmd/main.go` via `services/pkg/config/config.go`.

> [!CAUTION]
> `SUPABASE_SERVICE_ROLE_KEY` grants full access to Supabase Auth admin endpoints.
> Never log this key; never expose it to the frontend.

---

## Test notes

- **Unit — `CompleteProfile` happy path**: mock repo `Create` returning nil; mock
  `SetUserMetadata` returning nil; assert no error.
- **Unit — `CompleteProfile` idempotency (second call)**: mock `Create` returning
  `ErrConflict`; assert service returns nil (profile already complete) and retries
  `SetUserMetadata`.
- **Unit — `CompleteProfile` invalid programme**: mock `Create` returning `ErrNotFound`;
  assert service propagates `ErrNotFound`.
- **Unit — `CompleteProfile` admin API failure**: mock `SetUserMetadata` returning an
  error after successful `Create`; assert service returns 500-class error; profile row
  was written.
- **Unit — `ChangeBatch` self-change limit**: mock `ChangeBatch` returning
  `pkgerr.ErrForbidden`; assert handler returns 403.
- **Unit — `SubmitSupportRequest` duplicate pending batch**: mock repo returning DB unique
  constraint error; assert service wraps as `pkgerr.ErrConflict`.
- **Unit — `UpdateProfile` display name too long**: assert `ErrValidation` before repo
  is called.
- **Integration**: run against local PostgreSQL; create a profile, fetch directory entry
  (year_tag computed by view), self-change batch, attempt second self-change → 403.
- Coverage target ≥ 60% (MNT2).
