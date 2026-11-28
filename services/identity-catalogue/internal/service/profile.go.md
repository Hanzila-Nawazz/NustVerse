# `identity-catalogue/internal/service/profile.go`

**Purpose**: Business logic for profile operations (PROF1–6). Sits between handlers and repositories. Enforces authorization and profile completion rules.

## Interface

```go
type ProfileService interface {
    GetProfile(ctx context.Context, actorID, targetUserID uuid.UUID) (*model.Profile, error)
    CreateProfile(ctx context.Context, actorID uuid.UUID, req model.CreateProfileRequest) (*model.Profile, error)
    UpdateProfile(ctx context.Context, actorID uuid.UUID, req model.UpdateProfileRequest) (*model.Profile, error)
    ChangeBatch(ctx context.Context, actorID uuid.UUID, newYear int16) error
    IsProfileComplete(ctx context.Context, actorID uuid.UUID) (bool, error)
    GetRoles(ctx context.Context, actorID uuid.UUID) ([]string, error)
}
```

## Key rules enforced
- `CreateProfile`: verifies that the JWT user does not already have a profile before inserting (idempotent check). Calls `ProfileRepository.Create`.
- `UpdateProfile`: verifies `actorID == targetUserID`; returns `Forbidden` otherwise.
- `ChangeBatch`: delegates to `app_private.change_own_batch` via repo; this function enforces the one-time-change rule at DB level (PROF4).
- `GetProfile`: strips private fields (`section`, `residence`) if actor is not the owner and visibility flags are off.
- `IsProfileComplete`: checks that campus/school/programme/batch are all set (required before accessing most of the site).
