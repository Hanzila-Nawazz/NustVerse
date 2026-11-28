# `identity-catalogue/internal/repository/profile.go`

**Purpose**: Data access layer for the `profiles` and `user_roles` tables. All queries use parameterized SQL via `pgxpool`. Calls `app_private.*` functions where the business logic lives in the DB.

## Interface

```go
type ProfileRepository interface {
    GetByID(ctx context.Context, userID uuid.UUID) (*model.Profile, error)
    Create(ctx context.Context, userID uuid.UUID, req model.CreateProfileRequest) (*model.Profile, error)
    Update(ctx context.Context, userID uuid.UUID, req model.UpdateProfileRequest) (*model.Profile, error)
    ChangeBatch(ctx context.Context, userID uuid.UUID, newYear int16) error
    ListDirectory(ctx context.Context, programmeID uuid.UUID, page, perPage int) ([]*model.Profile, int, error)
    GetRoles(ctx context.Context, userID uuid.UUID) ([]string, error)
    IsActiveStudent(ctx context.Context, userID uuid.UUID) (bool, error)
    HasRole(ctx context.Context, userID uuid.UUID, roleCode string) (bool, error)
}
```

## SQL calls
| Method | SQL |
|---|---|
| `GetByID` | `SELECT` from `public.profile_directory` view (privacy-aware) |
| `Create` | `INSERT INTO public.profiles (...)` |
| `Update` | `UPDATE public.profiles SET ... WHERE user_id = $1` |
| `ChangeBatch` | `SELECT app_private.change_own_batch($1, $2)` |
| `IsActiveStudent` | `SELECT app_private.is_active_student($1)` |
| `HasRole` | `SELECT app_private.has_role($1, $2)` |

## Notes
- Returns `errors.NotFound("profile")` when a profile row is missing (pgx `pgx.ErrNoRows`).
- `ListDirectory` respects privacy flags via the `profile_directory` view.
