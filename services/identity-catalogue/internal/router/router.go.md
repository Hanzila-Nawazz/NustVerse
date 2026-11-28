# `services/identity-catalogue/internal/router/router.go`

## Purpose
Constructs the Chi HTTP router (`http.Handler`) for the `identity-catalogue` microservice (`AUTH1-5`, `PROF1-6`, `CAT1-6`, `MOD1`, `ADM1-5`, `PER4`, `SEC3-6`). Applies the global middleware pipeline (correlation ID, trusted real-IP resolution, structured JSON access logging, panic recovery, CORS, and >1 KB gzip compression), exposes unauthenticated `/healthz` and `/readyz` probes and public `GET /api/v1/auth/allowed-domains`, protects the internal Supabase Before User Created webhook with `RequireAuthHookSecret`, enforces tiered authentication (`Authenticate` alone for onboarding/suspended-account support appeals vs `Authenticate + RequireCompleteProfile` for catalogue browsing and public profiles vs `RequireAnyRole` / `RequireRole` for moderator/administrator endpoints), and returns standardized `httputil` JSON errors on `404`/`405`.

**Architectural & Contradiction Reconciliation**:
- **Fixes 6 contradictions from the earlier thin stub**:
  1. **Canonical probe paths (`/healthz` & `/readyz`)**: Replaces `/health/live` and `/health/ready` with `deps.Health.Mount(r)` (`/healthz` and `/readyz` per `services/pkg/telemetry/health.go` and `cmd/server/main.go.md`), optionally keeping `/health/live` and `/health/ready` only as unauthenticated compatibility aliases if legacy Compose checks still reference them.
  2. **Canonical `/api/v1` prefixes & Chi `{id}` syntax (`cmd/server/main.go.md`, `profile.go.md`, `admin.go.md`, `client.ts.md`)**: Replaces `/profiles/me`, `/profiles/:userID`, `/catalogue/**`, `/support`, `/admin/catalogue/**`, and `/admin/support/:id/review` with the full canonical `/api/v1/*` surface (including `GET /api/v1/auth/allowed-domains`, `POST /internal/auth/hooks/before-user-created`, `/api/v1/me/*`, `/api/v1/users/{id}`, `/api/v1/catalogue/*`, and `/api/v1/admin/*`).
  3. **Tiered auth gates for onboarding & suspended appeals (`PROF5`, `profile.go.md`, `support.go.md`)**: `GET/PUT /api/v1/me/profile` and `POST/GET /api/v1/me/support-requests` require `Authenticate(deps.Verifier)` **without** `RequireCompleteProfile` so newly registered users can complete onboarding (`/onboarding`) and suspended students can inspect their status and submit `"account_issue"` appeals. `POST /api/v1/me/batch`, `GET /api/v1/users/{id}`, and all `/api/v1/catalogue/*` routes enforce `RequireCompleteProfile`.
  4. **Standardized `pkg/middleware` + `go-chi/cors` (`logging.go.md`, `ratelimit.go.md`, `auth.go.md`)**: Replaces `zap` and `chi/middleware.RealIP` with `middleware.RequestID()`, `middleware.RealIP(deps.Config.Server.TrustProxy)`, `middleware.AccessLog(deps.Logger)`, `middleware.Recoverer(deps.Logger)`, `cors.Handler(...)`, and `middleware.Gzip(1024)`.
  5. **Admin RBAC via `middleware.RequireRole("administrator")` (NOT `profileRepo.HasRole`)**: Uses `middleware.RequireRole("administrator")` and `middleware.RequireAnyRole("moderator", "administrator")` backed by `Actor` loaded once by `Authenticate` (plus defense-in-depth checks inside `AdminService` and `CatalogueService`).
  6. **Reconciles `ProfileHandler` / `AdminHandler` vs optional `SupportHandler`**: `Dependencies` wires `AuthHook`, `Profile`, `Catalogue`, and `Admin` (`cmd/server/main.go.md`), with optional `Support *handler.SupportHandler` (`nil` by default) mounted without double-registering `/api/v1/me/support-requests` or `/api/v1/admin/support-requests*`.

## Imports
- `log/slog`
- `net/http`
- `github.com/go-chi/chi/v5`
- `github.com/go-chi/cors`
- `github.com/nustverse/nustverse/services/identity-catalogue/internal/handler`
- `github.com/nustverse/nustverse/services/pkg/config`
- `github.com/nustverse/nustverse/services/pkg/httputil`
- `github.com/nustverse/nustverse/services/pkg/middleware`
- `github.com/nustverse/nustverse/services/pkg/telemetry`

## Exports
```go
package router

type Dependencies struct {
	Config   config.Config
	Logger   *slog.Logger
	Verifier *middleware.Verifier
	Limiter  *middleware.Limiter
	Health   *telemetry.Checker
	AuthHook *handler.AuthHookHandler
	Profile  *handler.ProfileHandler
	Catalogue *handler.CatalogueHandler
	Admin    *handler.AdminHandler
	Support  *handler.SupportHandler // optional legacy split handler; nil when Profile & Admin own support routes
}

func New(deps Dependencies) http.Handler
```

Internal helpers:
```go
func notFoundHandler(w http.ResponseWriter, r *http.Request)
func methodNotAllowedHandler(w http.ResponseWriter, r *http.Request)
```

## Connections to Other Files
- Invoked by `services/identity-catalogue/cmd/server/main.go` (and `cmd/main.go`) with initialized `Verifier`, `Limiter`, `telemetry.Checker`, and domain handlers.
- Wires handlers from:
  - `services/identity-catalogue/internal/handler/auth_hook.go`
  - `services/identity-catalogue/internal/handler/profile.go`
  - `services/identity-catalogue/internal/handler/catalogue.go`
  - `services/identity-catalogue/internal/handler/admin.go`
  - `services/identity-catalogue/internal/handler/support.go` (optional when `deps.Support != nil`)
  - `services/pkg/telemetry/health.go` (and `services/identity-catalogue/internal/handler/health.go`)
- Applies shared middlewares from:
  - `services/pkg/middleware/logging.go` (`RequestID`, `AccessLog`, `Recoverer`, `Gzip`)
  - `services/pkg/middleware/auth.go` (`Authenticate`, `RequireCompleteProfile`, `RequireRole`, `RequireAnyRole`, `RequireAuthHookSecret`)
  - `services/pkg/middleware/ratelimit.go` (`RealIP`, `DefaultIPPolicy`)
- Uses `httputil.WriteError` (`services/pkg/httputil/response.go`) for `404` and `405` fallback JSON responses.
- Receives proxied traffic from Kong Gateway (`infra/kong/kong.yml` -> `http://identity-catalogue:8081`) and internal webhook calls from Supabase Auth.

## Endpoints / Logic Owned

### Global Middleware Stack (Order-Sensitive)
1. `middleware.RequestID()` — propagates/generates `X-Request-Id`.
2. `middleware.RealIP(deps.Config.Server.TrustProxy)` — reads `X-Real-IP`/`X-Forwarded-For` only when `TRUST_PROXY=true`.
3. `middleware.AccessLog(deps.Logger)` — structured JSON request logs (`method`, `path`, `status`, `duration_ms`, `actor_id`), suppressing `<400` probe noise and never logging tokens or emails (`SEC7`).
4. `middleware.Recoverer(deps.Logger)` — catches panics into sanitized `500 internal_error` JSON responses.
5. `cors.Handler(...)` — restricts `AllowedOrigins` from `deps.Config.Server.CORSAllowedOrigins`, methods `GET/POST/PUT/PATCH/DELETE/OPTIONS`, headers `Accept/Authorization/Content-Type/X-Request-Id`, `MaxAge: 300`.
6. `middleware.Gzip(1024)` — compresses compressible JSON responses `> 1 KiB` (`PER4`).

### Route Table

#### Probes, Public Auth Hint & Internal Auth Hook
| Method | Path | Middleware | Handler |
|---|---|---|---|
| `GET` | `/healthz` | None | `deps.Health.LivenessHandler()` |
| `GET` | `/readyz` | None | `deps.Health.ReadinessHandler()` |
| `GET` | `/api/v1/auth/allowed-domains` | `DefaultIPPolicy` | `deps.Catalogue.ListAllowedDomains` |
| `POST` | `/internal/auth/hooks/before-user-created` | `RequireAuthHookSecret + DefaultIPPolicy` | `deps.AuthHook.BeforeUserCreated` |

#### Authenticated Onboarding & Support Appeals (`Authenticate + DefaultIPPolicy`, no `RequireCompleteProfile`)
| Method | Path | Handler | Purpose |
|---|---|---|---|
| `GET` | `/api/v1/me/profile` | `deps.Profile.GetMe` | Fetch current user onboarding/profile/role state |
| `PUT` | `/api/v1/me/profile` | `deps.Profile.UpsertMe` | Create initial profile or update display/visibility fields |
| `POST` | `/api/v1/me/support-requests` | `deps.Profile.CreateSupportRequest` (or `deps.Support.CreateRequest`) | Submit batch correction / account appeal / feedback |
| `GET` | `/api/v1/me/support-requests` | `deps.Profile.ListMySupportRequests` (or `deps.Support.ListMyRequests`) | List caller's own support requests |

#### Active Complete-Profile Student & Catalogue Routes (`Authenticate + RequireCompleteProfile + DefaultIPPolicy`)
| Method | Path | Role Guard | Handler |
|---|---|---|---|
| `POST` | `/api/v1/me/batch` | Active student | `deps.Profile.ChangeOwnBatch` |
| `GET` | `/api/v1/users/{id}` | Active student | `deps.Profile.GetPublicProfile` |
| `GET` | `/api/v1/catalogue/campuses` | Active student | `deps.Catalogue.ListCampuses` |
| `GET` | `/api/v1/catalogue/schools` | Active student | `deps.Catalogue.ListSchools` |
| `GET` | `/api/v1/catalogue/programmes` | Active student | `deps.Catalogue.ListProgrammes` |
| `GET` | `/api/v1/catalogue/courses` | Active student | `deps.Catalogue.ListCourses` |
| `GET` | `/api/v1/catalogue/courses/{id}` | Active student | `deps.Catalogue.GetCourse` |
| `GET` | `/api/v1/catalogue/instructors` | Active student | `deps.Catalogue.ListInstructors` |
| `GET` | `/api/v1/catalogue/terms` | Active student | `deps.Catalogue.ListTerms` |
| `GET` | `/api/v1/catalogue/resource-types` | Active student | `deps.Catalogue.ListResourceTypes` |
| `GET` | `/api/v1/catalogue/offerings` | Active student | `deps.Catalogue.ListOfferings` |
| `GET` | `/api/v1/catalogue/tags` | Active student | `deps.Catalogue.ListTags` |
| `POST` | `/api/v1/catalogue/requests` | Active student | `deps.Catalogue.CreateRequest` |
| `GET` | `/api/v1/me/catalogue-requests` | Active student | `deps.Catalogue.ListMyRequests` |
| `GET` | `/api/v1/catalogue/requests/queue` | `RequireAnyRole("moderator", "administrator")` | `deps.Catalogue.ListRequestQueue` |
| `POST` | `/api/v1/catalogue/requests/{id}/review` | `RequireAnyRole("moderator", "administrator")` | `deps.Catalogue.ReviewRequest` |

#### Administrator Governance (`/api/v1/admin/*`, `Authenticate + RequireCompleteProfile + RequireRole("administrator") + DefaultIPPolicy`)
- **Catalogue CRUD**: `POST /campuses`, `PATCH /campuses/{id}`, `POST /schools`, `PATCH /schools/{id}`, `POST /programmes`, `PATCH /programmes/{id}`, `POST /courses`, `PATCH /courses/{id}`, `POST /instructors`, `PATCH /instructors/{id}`, `POST /terms`, `POST /offerings`, `POST /offerings/merge`, `POST /resource-types`, `PATCH /resource-types/{id}`, `GET /domains`, `POST /domains`, `PATCH /domains/{id}`, `POST /tags`, `PATCH /tags/{id}` -> `deps.Admin.*`.
- **Links & Aliases**: `POST /courses/{id}/programmes`, `DELETE /courses/{id}/programmes/{programmeId}`, `POST /courses/{id}/aliases`, `DELETE /courses/{id}/aliases/{aliasId}`, `POST /instructors/{id}/schools`, `DELETE /instructors/{id}/schools/{schoolId}` -> `deps.Admin.*`.
- **Users, Roles, Scopes & Suspensions**: `GET /users`, `POST /users/{id}/roles`, `DELETE /users/{id}/roles/{role}`, `PUT /users/{id}/moderator-scopes`, `POST /users/{id}/suspend`, `POST /users/{id}/unsuspend` -> `deps.Admin.*`.
- **Support, Audit & Stats**: `GET /support-requests`, `POST /support-requests/{id}/review` (via `deps.Admin` or `deps.Support` if split), `GET /audit-logs`, `GET /stats` -> `deps.Admin.*`.

## DB Tables & Columns Touched
- None directly in router; `middleware.Authenticate` and `RequireCompleteProfile` resolve actor state via Redis cache and PostgreSQL (`auth.users`, `public.profiles`, `public.user_roles`). Downstream handlers access `public.campuses`, `public.schools`, `public.programmes`, `public.courses`, `public.programme_courses`, `public.course_aliases`, `public.instructors`, `public.instructor_schools`, `public.terms`, `public.course_offerings`, `public.allowed_email_domains`, `public.resource_types`, `public.tags`, `public.profiles`, `public.profile_directory`, `public.roles`, `public.user_roles`, `public.moderator_scopes`, `public.support_requests`, `public.catalogue_requests`, `public.audit_log`, `public.search_no_results`, `public.resources`, and `public.helpful_votes`.

## Error Handling
- `r.NotFound(notFoundHandler)` -> `404 not_found` JSON `ErrorResponse` with `request_id`.
- `r.MethodNotAllowed(methodNotAllowedHandler)` -> `405 method_not_allowed` JSON `ErrorResponse` with `request_id`.
- `RequireAuthHookSecret` -> `401 unauthorized` on invalid/missing `X-Supabase-Hook-Secret` / Bearer hook secret.
- `Authenticate` -> `401 unauthorized`; `RequireCompleteProfile` -> `403 email_not_verified` / `account_suspended` / `profile_incomplete`; `RequireRole` / `RequireAnyRole` -> `403 forbidden`; `DefaultIPPolicy` -> `429 rate_limited`.
- Health probes (`/healthz`, `/readyz`) bypass auth and rate limiting.

## Config / Env Vars
- Consumes via `deps.Config` (`services/pkg/config/config.go`):
  - `CORS_ALLOWED_ORIGINS`, `TRUST_PROXY` (`ServerConfig`)
  - `SUPABASE_AUTH_HOOK_SECRET` (`AuthConfig`)
  - `RATE_LIMIT_RPM` (`RedisConfig`, default `120`)
  - `PORT` (default `8081`, used by `cmd/server/main.go`).

## Test Notes
- Router tests (`router_test.go` with `httptest` and stub handlers/verifiers):
  - `GET /healthz`, `GET /readyz`, and `GET /api/v1/auth/allowed-domains` succeed without JWT.
  - `POST /internal/auth/hooks/before-user-created` rejects missing/wrong hook secret (`401`) and passes with constant-time matching secret.
  - Incomplete or suspended actor can reach `GET /api/v1/me/profile` and `POST /api/v1/me/support-requests`, but receives `403 profile_incomplete` / `403 account_suspended` on `GET /api/v1/catalogue/campuses` and `GET /api/v1/users/{id}`.
  - Non-admin actor receives `403 forbidden` on `/api/v1/admin/*`, and non-moderator student receives `403 forbidden` on `GET /api/v1/catalogue/requests/queue`.
  - Unknown routes return `404`, wrong HTTP methods return `405`, and `> 1 KiB` JSON responses gzip cleanly (`PER4`).
