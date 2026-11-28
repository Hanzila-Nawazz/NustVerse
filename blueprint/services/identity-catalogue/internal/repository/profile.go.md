# Blueprint: `services/identity-catalogue/internal/repository/profile.go`

## Purpose

Data-access layer for user profiles in the **identity-catalogue** service. Implements
the `ProfileRepository` interface declared in
`services/identity-catalogue/internal/service/profile.go`. All queries run via the
service-role `pgxpool.Pool` (bypasses RLS as approved; see `services/pkg/db/pool.go`).

Responsibilities:
- **CRUD on `profiles`** — insert on first completion, update metadata, fetch own profile.
- **Read `profile_directory` view** — privacy-filtered public entry with computed `year_tag`.
- **Batch self-change** — call `app_private.change_own_batch(actor_id, new_year)`.
- **Support requests** — insert into `support_requests` (category, reason, requested_year).
- **Programme existence check** — confirm `programme_id` references a valid, active
  row in `programmes` before creating a profile (PROF2).
- Error translation: map PostgreSQL error codes and DB exceptions to `pkgerr` sentinels so
  the service layer can produce correct HTTP responses without knowing SQL details.

---

## Package

```go
package repository
```

---

## Imports

```go
import (
    "context"
    "errors"
    "strings"

    "github.com/jackc/pgx/v5"
    "github.com/jackc/pgx/v5/pgxpool"
    "github.com/nustverse/identity-catalogue/internal/model" // model/profile.go
    pkgerr "github.com/nustverse/services/pkg/errors"        // services/pkg/errors/errors.go
)
```

---

## Exports

### Repository type

```go
// ProfileRepo implements service.ProfileRepository using pgx/v5.
type ProfileRepo struct {
    db *pgxpool.Pool
}

// NewProfileRepo creates a ProfileRepo.
func NewProfileRepo(db *pgxpool.Pool) *ProfileRepo
```

### Methods

```go
// GetByID returns the full profiles row for the given user UUID.
// Returns pkgerr.ErrNotFound if no row exists.
func (r *ProfileRepo) GetByID(
    ctx context.Context,
    userID string,
) (*model.Profile, error)

// GetDirectoryEntry returns the profile_directory view row for the given user UUID.
// Returns pkgerr.ErrNotFound if no row exists.
func (r *ProfileRepo) GetDirectoryEntry(
    ctx context.Context,
    userID string,
) (*model.ProfileDirectoryEntry, error)

// Create inserts a new profiles row.
// Returns pkgerr.ErrConflict if a profile with that id already exists
//   (PostgreSQL SQLSTATE 23505 — unique_violation on the primary key).
// Returns pkgerr.ErrNotFound if programme_id does not reference a valid programme.
func (r *ProfileRepo) Create(
    ctx context.Context,
    p *model.CreateProfileInput,
) error

// Update applies display_name, section, residence, show_section, show_residence.
// Does NOT touch programme_id, admission_year, batch_self_changes, or suspended_at.
// Returns pkgerr.ErrNotFound if no row with the given userID exists.
func (r *ProfileRepo) Update(
    ctx context.Context,
    userID string,
    p *model.UpdateProfileInput,
) error

// ChangeBatch calls app_private.change_own_batch(actor_id, new_year) in a transaction.
// Returns pkgerr.ErrForbidden when the DB raises ERRCODE 42501
//   (batch_self_changes >= 1 or profile not active).
func (r *ProfileRepo) ChangeBatch(
    ctx context.Context,
    userID string,
    newYear int,
) error

// CreateSupportRequest inserts a row into support_requests.
// Returns the new request UUID (support_requests.id).
// Returns pkgerr.ErrConflict on unique index violation
//   (support_requests_pending_batch_key: one pending batch_correction per user).
func (r *ProfileRepo) CreateSupportRequest(
    ctx context.Context,
    userID string,
    req *model.SupportRequestInput,
) (string, error)
```

---

## SQL queries

### `GetByID`

```sql
SELECT id, display_name, programme_id, admission_year, section, residence,
       show_section, show_residence, batch_self_changes,
       suspended_at, suspension_reason, created_at, updated_at
FROM public.profiles
WHERE id = $1;
```

### `GetDirectoryEntry`

```sql
SELECT id, display_name, programme_id, school_id, campus_id,
       admission_year, section, residence, year_tag
FROM public.profile_directory
WHERE id = $1;
```

### `Create`

```sql
INSERT INTO public.profiles (
    id, display_name, programme_id, admission_year,
    section, residence, show_section, show_residence
) VALUES ($1, $2, $3, $4, $5, $6, $7, $8);
```

> [!NOTE]
> `batch_self_changes` defaults to 0; `created_at`/`updated_at` default to `now()`.
> The `profiles_student_role` trigger inserts a `student` row into `user_roles` automatically.

### `Update`

```sql
UPDATE public.profiles
SET display_name    = COALESCE($2, display_name),
    section         = $3,                   -- nil clears; explicit NULL allowed
    residence       = $4,                   -- nil clears
    show_section    = COALESCE($5, show_section),
    show_residence  = COALESCE($6, show_residence)
WHERE id = $1;
```

> [!NOTE]
> `updated_at` is maintained by the `profiles_touch` trigger (migration 20261125000200).

### `ChangeBatch`

```sql
-- Called inside a transaction to avoid partial execution.
SELECT app_private.change_own_batch($1, $2);
```

ERRCODE `42501` from the DB function → `pkgerr.ErrForbidden`.

### `CreateSupportRequest`

```sql
INSERT INTO public.support_requests (
    user_id, category, reason, requested_year
) VALUES ($1, $2, $3, $4)
RETURNING id;
```

Columns:
- `user_id` — uuid (references `profiles.id`)
- `category` — text: `batch_correction`, `account_issue`, `feedback`, `other`
- `reason` — text NOT NULL
- `requested_year` — smallint, only when `category = 'batch_correction'`; NULL otherwise

Unique index `support_requests_pending_batch_key` on `(user_id) WHERE status = 'pending'
AND category = 'batch_correction'` → SQLSTATE `23505` → `pkgerr.ErrConflict`.

---

## DB tables / columns touched

| Table / View | Columns | Operation |
|---|---|---|
| `profiles` | `id`, `display_name`, `programme_id`, `admission_year`, `section`, `residence`, `show_section`, `show_residence`, `batch_self_changes`, `suspended_at`, `suspension_reason`, `created_at`, `updated_at` | SELECT, INSERT, UPDATE |
| `profile_directory` (view) | `id`, `display_name`, `programme_id`, `school_id`, `campus_id`, `admission_year`, `section`, `residence`, `year_tag` | SELECT |
| `support_requests` | `id`, `user_id`, `category`, `reason`, `requested_year`, `status`, `created_at` | INSERT, SELECT (id via RETURNING) |
| `programmes` | `id` | implicit FK check on INSERT; explicit SELECT for existence check in `Create` |
| `user_roles` | `user_id`, `role_code` | INSERT via trigger `profiles_student_role` (not direct) |

All via service-role pool; RLS bypassed.

---

## Error mapping

| PostgreSQL condition | Go error returned |
|---|---|
| SQLSTATE `23505` on `profiles` PK (profile exists) | `pkgerr.ErrConflict` |
| SQLSTATE `23503` FK violation on `programme_id` | `pkgerr.ErrNotFound` (programme not found) |
| SQLSTATE `23505` on `support_requests_pending_batch_key` | `pkgerr.ErrConflict` |
| SQLSTATE `42501` from `app_private.change_own_batch` | `pkgerr.ErrForbidden` |
| `pgx.ErrNoRows` on SELECT | `pkgerr.ErrNotFound` |
| Other DB error | wrapped with `fmt.Errorf("...: %w", err)` |

```go
// mapPgError translates pgconn.PgError codes to pkgerr sentinels.
func mapPgError(err error, conflictTarget string) error {
    var pgErr *pgconn.PgError
    if errors.As(err, &pgErr) {
        switch pgErr.Code {
        case "23505":
            return pkgerr.ErrConflict
        case "23503":
            return pkgerr.ErrNotFound
        case "42501":
            return pkgerr.ErrForbidden
        }
    }
    if errors.Is(err, pgx.ErrNoRows) {
        return pkgerr.ErrNotFound
    }
    return err
}
```

---

## Connections to other files

| File | Relationship |
|---|---|
| `services/identity-catalogue/internal/service/profile.go` | Declares `ProfileRepository` interface; this file is the concrete implementation |
| `services/identity-catalogue/internal/model/profile.go` | `Profile`, `ProfileDirectoryEntry`, `CreateProfileInput`, `UpdateProfileInput`, `SupportRequestInput` |
| `services/identity-catalogue/cmd/main.go` | Calls `NewProfileRepo(pool)` and injects it into `NewProfileService` |
| `services/pkg/db/pool.go` | Provides `*pgxpool.Pool` via service-role DSN |
| `services/pkg/errors/errors.go` | Sentinel errors; must import the same module version |
| `services/identity-catalogue/go.mod` | Module: `github.com/nustverse/identity-catalogue`; declares `pgx/v5` dependency |

---

## Config / env vars

None consumed directly. The pool DSN comes from `DATABASE_URL` via
`services/pkg/config/config.go`, read by `cmd/main.go` before `NewProfileRepo` is called.

---

## Test notes

- **Unit — `GetByID` found**: seed a `profiles` row; assert all fields returned correctly,
  including `batch_self_changes = 0`.
- **Unit — `GetByID` not found**: query a random UUID; assert `pkgerr.ErrNotFound`.
- **Unit — `Create` success**: insert; then `GetByID` returns the row; also verify
  `user_roles` has a `student` entry (trigger test).
- **Unit — `Create` duplicate**: insert twice with the same UUID; assert `pkgerr.ErrConflict`.
- **Unit — `Create` bad programme**: pass a non-existent `programme_id`; assert
  `pkgerr.ErrNotFound` (FK violation).
- **Unit — `Update`**: create a profile; update `display_name`; `GetByID` returns new name.
- **Unit — `ChangeBatch` first time**: assert no error; profile `admission_year` updated;
  `batch_self_changes = 1`.
- **Unit — `ChangeBatch` second time**: assert `pkgerr.ErrForbidden`.
- **Unit — `CreateSupportRequest` duplicate pending batch**: create one; create second;
  assert `pkgerr.ErrConflict`.
- **Unit — `GetDirectoryEntry` privacy**: create profile with `show_section = false`;
  assert `section = nil` in directory entry; set `show_section = true`; assert non-nil.
- Run against local PostgreSQL (migration 20261125000200 applied).
- Coverage target ≥ 60% (MNT2).
