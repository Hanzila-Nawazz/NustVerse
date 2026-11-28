# `services/identity-catalogue/internal/handler/profile.go`

## Purpose
Exposes HTTP JSON handlers for student profile onboarding/lookup/updates, one-time admission batch self-correction, privacy-masked public user profiles, and student support request intake/history (`PROF1-6`, `SEC6`, `SEC7`, `20261125000200`, `20261125000900`). Extracts the authenticated `middleware.Actor`, decodes strict JSON payloads via `httputil`, delegates validation and Redis cache invalidation to `service.ProfileService`, and provides the package-local `actorOrUnauthorized` helper shared across `services/identity-catalogue/internal/handler/`.

**Architectural & Contradiction Reconciliation**:
- **Fixes 6 contradictions from the earlier thin stub**:
  1. **Canonical `/api/v1` paths & Chi `{id}` syntax (`cmd/server/main.go.md`, `cmd/main.go.md`, `frontend/src/lib/api/client.ts.md`)**: Replaces `/profiles/me`, `POST /profiles`, `PATCH /profiles/me`, `/profiles/me/batch`, and `/profiles/:userID` with:
     - `GET /api/v1/me/profile` (`GetMe`)
     - `PUT /api/v1/me/profile` (`UpsertMe` — idempotent onboarding + self-service update)
     - `POST /api/v1/me/batch` (`ChangeOwnBatch`)
     - `GET /api/v1/users/{id}` (`GetPublicProfile`)
     - `POST /api/v1/me/support-requests` (`CreateSupportRequest`)
     - `GET /api/v1/me/support-requests` (`ListMySupportRequests`)
  2. **Canonical `ProfileServicer` & DTOs (`service/profile_service.go.md`, `repository/profile_repo.go.md`)**: Replaces `ProfileService` / `model.Profile` with `ProfileServicer` consuming `service.UpsertProfileInput` and `service.CreateSupportRequestInput` and returning `repository.MyProfile`, `repository.PublicProfile`, and `repository.SupportRequest`.
  3. **Uses `middleware.ActorFromContext` via `actorOrUnauthorized` (NOT `UserIDFromContext`)**: Allows `GetMe`, `UpsertMe`, `CreateSupportRequest`, and `ListMySupportRequests` to serve authenticated users before profile completion (onboarding) and while suspended (`account_issue` appeals), whereas `ChangeOwnBatch` and `GetPublicProfile` are protected by `RequireCompleteProfile`.
  4. **`ChangeOwnBatch` returns `200 OK` with updated `repository.MyProfile`**: Matches `api.profile.changeOwnBatch` in `frontend/src/lib/api/client.ts.md` and `ProfileService.ChangeOwnBatch` in `profile_service.go.md`.
  5. **Owns student support endpoints (`PROF5`, `support.go.md`)**: In `cmd/server/main.go.md`, `ProfileHandler` serves `POST/GET /api/v1/me/support-requests` directly (while `AdminHandler` serves `/api/v1/admin/support-requests*`); if `handler/support.go` is mounted separately in `router.go`, do not double-register the same paths.
  6. **Standardized `httputil` envelopes & error handling**: Replaces deprecated `pkg/response` and `pkg/errors` with `httputil.DecodeJSON`, `httputil.ParseUUIDParam`, `httputil.ParsePagination`, `httputil.WriteJSON`, and `httputil.WriteAppError`.

## Imports
- `context`
- `net/http`
- `github.com/google/uuid`
- `github.com/nustverse/nustverse/services/identity-catalogue/internal/repository`
- `github.com/nustverse/nustverse/services/identity-catalogue/internal/service`
- `github.com/nustverse/nustverse/services/pkg/db`
- `github.com/nustverse/nustverse/services/pkg/httputil`
- `github.com/nustverse/nustverse/services/pkg/middleware`

## Exports
```go
package handler

type ProfileServicer interface {
	GetMyProfile(ctx context.Context, actor middleware.Actor) (repository.MyProfile, error)
	UpsertMe(ctx context.Context, actor middleware.Actor, input service.UpsertProfileInput) (repository.MyProfile, error)
	ChangeOwnBatch(ctx context.Context, actor middleware.Actor, newYear int16) (repository.MyProfile, error)
	GetPublicProfile(ctx context.Context, targetUserID uuid.UUID) (repository.PublicProfile, error)
	CreateSupportRequest(ctx context.Context, actor middleware.Actor, input service.CreateSupportRequestInput) (repository.SupportRequest, error)
	ListMySupportRequests(ctx context.Context, actor middleware.Actor, limit, offset int) ([]repository.SupportRequest, int64, error)
}

type ChangeOwnBatchRequest struct {
	AdmissionYear int16 `json:"admission_year"`
}

type ProfileHandler struct {
	svc ProfileServicer
}

func NewProfileHandler(svc ProfileServicer) *ProfileHandler

func (h *ProfileHandler) GetMe(w http.ResponseWriter, r *http.Request)
func (h *ProfileHandler) UpsertMe(w http.ResponseWriter, r *http.Request)
func (h *ProfileHandler) ChangeOwnBatch(w http.ResponseWriter, r *http.Request)
func (h *ProfileHandler) GetPublicProfile(w http.ResponseWriter, r *http.Request)
func (h *ProfileHandler) CreateSupportRequest(w http.ResponseWriter, r *http.Request)
func (h *ProfileHandler) ListMySupportRequests(w http.ResponseWriter, r *http.Request)
```

Package-local helper (shared across `services/identity-catalogue/internal/handler/{profile,catalogue,admin,support}.go`):
```go
func actorOrUnauthorized(w http.ResponseWriter, r *http.Request) (middleware.Actor, bool)
```

## Connections to Other Files
- Mounted in `services/identity-catalogue/internal/router/router.go`:
  - `GET /api/v1/me/profile`, `PUT /api/v1/me/profile`, `POST /api/v1/me/support-requests`, `GET /api/v1/me/support-requests`: behind `Authenticate` + `DefaultIPPolicy` (no `RequireCompleteProfile`, allowing `/onboarding` and suspended appeals).
  - `POST /api/v1/me/batch`, `GET /api/v1/users/{id}`: behind `Authenticate` + `RequireCompleteProfile` + `DefaultIPPolicy`.
- Constructed in `services/identity-catalogue/cmd/server/main.go`, receiving `*service.ProfileService` (`services/identity-catalogue/internal/service/profile_service.go`).
- Returns DTOs (`MyProfile`, `PublicProfile`, `SupportRequest`) from `services/identity-catalogue/internal/repository/profile_repo.go`.
- Exports package-local `actorOrUnauthorized` used by `services/identity-catalogue/internal/handler/admin.go`, `catalogue.go`, and `support.go`.
- Uses `httputil` (`DecodeJSON`, `ParseUUIDParam`, `ParsePagination`, `WriteJSON`, `WriteError`, `WriteAppError`, `ListResponse`, `PageMeta`) from `services/pkg/httputil/response.go`.
- Consumed by `frontend/src/lib/api/client.ts` (`api.profile.*`), `frontend/src/app/onboarding/page.tsx`, `frontend/src/app/profile/page.tsx`, and `frontend/src/app/users/[id]/page.tsx`.
- Routed upstream by Kong (`infra/kong/kong.yml` -> `http://identity-catalogue:8081`).

## Endpoints / Logic Owned

| Method | Path | Middleware | Handler Method | Success Status | Response Body |
|---|---|---|---|---|---|
| `GET` | `/api/v1/me/profile` | `Authenticate` | `GetMe` | `200 OK` | `repository.MyProfile` |
| `PUT` | `/api/v1/me/profile` | `Authenticate` | `UpsertMe` | `200 OK` | `repository.MyProfile` |
| `POST` | `/api/v1/me/batch` | `Authenticate + Complete` | `ChangeOwnBatch` | `200 OK` | `repository.MyProfile` |
| `GET` | `/api/v1/users/{id}` | `Authenticate + Complete` | `GetPublicProfile` | `200 OK` | `repository.PublicProfile` |
| `POST` | `/api/v1/me/support-requests` | `Authenticate` | `CreateSupportRequest` | `201 Created` | `repository.SupportRequest` |
| `GET` | `/api/v1/me/support-requests` | `Authenticate` | `ListMySupportRequests` | `200 OK` | `httputil.ListResponse[repository.SupportRequest]` |

- **`GetMe` (`GET /api/v1/me/profile`, `PROF1-5`)**:
  - Extracts `actor` via `actorOrUnauthorized`.
  - Calls `h.svc.GetMyProfile(r.Context(), actor)` and writes `200 OK` JSON `repository.MyProfile` (normalizes `nil` `Roles` to `[]string{}`; exposes `has_profile`, `is_profile_complete`, `year_tag`, `batch_self_changes`, `is_suspended`, `suspension_reason`, `moderator_scopes`).
- **`UpsertMe` (`PUT /api/v1/me/profile`, `PROF1-3`)**:
  - Extracts `actor`; decodes `service.UpsertProfileInput` via `httputil.DecodeJSON(w, r, &in, 32<<10)`.
  - Calls `h.svc.UpsertMe(r.Context(), actor, in)` and writes `200 OK` JSON `repository.MyProfile`.
- **`ChangeOwnBatch` (`POST /api/v1/me/batch`, `PROF4`)**:
  - Extracts `actor`; decodes `ChangeOwnBatchRequest` (`{"admission_year": 2024}`) via `httputil.DecodeJSON(w, r, &req, 16<<10)`.
  - Calls `h.svc.ChangeOwnBatch(r.Context(), actor, req.AdmissionYear)` and writes `200 OK` JSON `repository.MyProfile`.
- **`GetPublicProfile` (`GET /api/v1/users/{id}`, `PROF3`, `PROF6`, `SEC7`)**:
  - Extracts `actor` (`401` if unauthenticated; guests cannot browse), parses `{id}` via `httputil.ParseUUIDParam(r, "id")`.
  - Calls `h.svc.GetPublicProfile(r.Context(), targetID)` and writes `200 OK` JSON `repository.PublicProfile` (never returns email, hides `section`/`residence` unless opted in, includes `year_tag`, `published_resource_count`, `helpful_vote_total`).
- **`CreateSupportRequest` (`POST /api/v1/me/support-requests`, `PROF4`, `PROF5`)**:
  - Extracts `actor`; decodes `service.CreateSupportRequestInput` (`category`, optional `requested_year`, `reason`) via `httputil.DecodeJSON(w, r, &in, 32<<10)`.
  - Calls `h.svc.CreateSupportRequest(r.Context(), actor, in)` and writes `201 Created` JSON `repository.SupportRequest`.
- **`ListMySupportRequests` (`GET /api/v1/me/support-requests`, `PROF5`, `PER4`)**:
  - Extracts `actor`; parses pagination via `httputil.ParsePagination(r, 20, 50)`.
  - Calls `h.svc.ListMySupportRequests(r.Context(), actor, perPage, offset)`, normalizes `nil` slice to `[]repository.SupportRequest{}`, computes `HasMore: int64(offset)+int64(len(items)) < total`, and writes `200 OK` with `httputil.ListResponse[repository.SupportRequest]`.

## DB Tables & Columns Touched
None directly in handler; delegates through `ProfileService` -> `ProfileRepo` to:
- `public.profiles` (`id`, `display_name`, `programme_id`, `admission_year`, `section`, `residence`, `show_section`, `show_residence`, `batch_self_changes`, `suspended_at`, `suspension_reason`, `created_at`, `updated_at`)
- `public.profile_directory` view (`id`, `display_name`, `programme_id`, `school_id`, `campus_id`, `admission_year`, `section`, `residence`, `year_tag`)
- `public.programmes`, `public.schools`, `public.campuses`, `public.user_roles`, `public.moderator_scopes`
- `public.support_requests` (`id`, `user_id`, `category`, `requested_year`, `reason`, `status`, `reviewed_by`, `review_reason`, `reviewed_at`, `created_at`)
- `public.resources`, `public.helpful_votes` (for `PROF6` public counts)
- `auth.users` (`id`, `email`, `email_confirmed_at` — `GetMe` only; never returned on `GetPublicProfile`)
- SQL function `app_private.change_own_batch(uuid, smallint)`.

## Error Handling
- Missing `Actor` returns `401 unauthorized` via `actorOrUnauthorized` (`httputil.WriteError`).
- Malformed `{id}` UUID, invalid pagination query, malformed/unknown-field JSON, wrong `Content-Type`, or oversized body (`> 16 KiB` / `32 KiB`) returns `400`/`413`/`415` via `httputil.WriteAppError`.
- Service/DB domain failures propagate via `httputil.WriteAppError`:
  - `403 email_not_verified` / `account_suspended` / `profile_incomplete` / `forbidden`
  - `404 not_found` (missing or suspended target in `GetPublicProfile`)
  - `409 conflict` (attempting to change `programme_id` via `UpsertMe`, second self-service batch change, or duplicate pending `batch_correction` support request)
  - `422 validation_error` (blank `display_name`, invalid `residence`, `section > 30` chars, invalid `admission_year`, or invalid support `category`/`requested_year`/`reason`)
  - `500`/`503`: masked safely without SQL details (`SEC6`).

## Config / Env Vars
- None directly (`STATUS_CACHE_TTL` and `REDIS_ADDR` affect Redis cache invalidation inside `service.ProfileService`).

## Test Notes
- Handler unit tests (`profile_test.go` using `net/http/httptest` and mock `ProfileServicer`):
  - All 6 endpoints return `401 unauthorized` when `Actor` is absent.
  - `GetMe` and `CreateSupportRequest` succeed for authenticated users with `HasProfile == false` (for `GetMe`) or `IsSuspended == true` (`account_issue` appeal for `CreateSupportRequest`).
  - `UpsertMe` rejects unknown JSON fields (`400`), oversized payloads (`413`), and forwards `service.UpsertProfileInput` cleanly.
  - `ChangeOwnBatch` returns `200 OK` with updated `MyProfile` and propagates `409 conflict` on second self-change.
  - `GetPublicProfile` returns `400 validation_error` on `/api/v1/users/not-a-uuid` and omits `email`.
  - `ListMySupportRequests` serializes empty slices as `{"items": [], "pagination": {...}}` (never `null`).
