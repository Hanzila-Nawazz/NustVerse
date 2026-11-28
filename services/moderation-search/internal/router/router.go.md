# `services/moderation-search/internal/router/router.go`

## Purpose
Constructs the Chi HTTP router (`http.Handler`) for the `moderation-search` microservice (`SRCH1-9`, `MOD1-7`, `NOTF1-6`, `ADM3-5`, `PER4`, `SEC3`, `SEC4`, `SEC6`). Applies the global middleware pipeline (correlation ID, trusted real-IP resolution, structured JSON access logging, panic recovery, CORS, and >1 KB gzip compression), exposes unauthenticated `/healthz` and `/readyz` probes outside auth/rate limits, mounts all `/api/v1` search, notification, course-follow, moderation, and admin endpoints behind Supabase JWT verification, active/complete profile enforcement, IP rate limiting, and RBAC guards, and returns standardized `httputil` JSON errors for `404`/`405`.

**Architectural & Contradiction Reconciliation**:
- **Fixes 6 contradictions from the earlier thin stub**:
  1. **Canonical probe paths (`/healthz` & `/readyz`)**: Replaces `/health/live` and `/health/ready` with `deps.Health.Mount(r)` (`/healthz` and `/readyz` per `services/pkg/telemetry/health.go` and `services/moderation-search/internal/handler/health.go`), optionally keeping `/health/live` and `/health/ready` only as compatibility aliases outside auth.
  2. **Canonical `/api/v1` prefixes & Chi `{id}` syntax**: Replaces unprefixed routes and `:resourceID`/`:id` syntax with Chi v5 `/api/v1/...` routes using `{id}` (matching `httputil.ParseUUIDParam(r, "id")`, `infra/kong/kong.yml`, and `frontend/src/lib/api/client.ts`).
  3. **Includes Notification & Course-Follow routes (`notification.go`, `NOTF1-6`)**: Mounts all 9 `/api/v1/me/notifications*`, `/api/v1/me/notification-preferences`, `/api/v1/me/course-follows`, and `/api/v1/courses/{id}/follow` endpoints owned by `NotificationHandler`.
  4. **Adds missing Search/Moderation Admin routes (`ADM3`, `ADM5`, `MOD7`, `SRCH9`)**: Mounts `GET /api/v1/admin/moderation/escalated`, `GET /api/v1/admin/resources/hidden`, `DELETE /api/v1/admin/resources/{id}`, and `GET /api/v1/admin/no-result-queries`.
  5. **Reconciles `catalogue-requests` and `audit-log` ownership (`catalogue.go`, `admin.go`, `audit.go`, `cmd/server/main.go`)**:
     - `GET /api/v1/catalogue/requests/queue` and `POST /api/v1/catalogue/requests/{id}/review` are owned by `services/identity-catalogue/internal/handler/catalogue.go` (`CatalogueHandler`) so `moderation-search` does not duplicate catalogue mutations.
     - Global `GET /api/v1/admin/audit-logs` is canonically owned by `services/identity-catalogue/internal/handler/admin.go` (`AdminHandler.ListAuditLogs`), while per-resource audit history is embedded in `GET /api/v1/moderation/resources/{id}` (`ModerationHandler.GetDetail`). If `deps.Audit` (`*handler.AuditHandler`) is optionally provided for standalone per-resource history, mount `GET /api/v1/moderation/resources/{id}/history` under `RequireAnyRole("moderator", "administrator")` without shadowing `identity-catalogue`'s `/api/v1/admin/audit-logs`.
  6. **Enforces complete-profile and RBAC middleware (`AUTH4`, `PROF1`, `MOD1`, `ADM2`)**: Applies `middleware.RequireCompleteProfile` on `/api/v1/*` and `middleware.RequireAnyRole("moderator", "administrator")` / `middleware.RequireRole("administrator")` at the router layer alongside service-layer defense-in-depth.

## Imports
- `log/slog`
- `net/http`
- `time`
- `github.com/go-chi/chi/v5`
- `github.com/go-chi/cors`
- `github.com/nustverse/nustverse/services/moderation-search/internal/handler`
- `github.com/nustverse/nustverse/services/pkg/config`
- `github.com/nustverse/nustverse/services/pkg/httputil`
- `github.com/nustverse/nustverse/services/pkg/middleware`
- `github.com/nustverse/nustverse/services/pkg/telemetry`

## Exports
```go
package router

type Dependencies struct {
	Config       config.Config
	Logger       *slog.Logger
	Verifier     *middleware.Verifier
	Limiter      *middleware.Limiter
	Health       *telemetry.Checker
	Moderation   *handler.ModerationHandler
	Search       *handler.SearchHandler
	Notification *handler.NotificationHandler
	Audit        *handler.AuditHandler // optional; nil when audit logs are served solely via identity-catalogue & ModerationHandler.GetDetail
}

func New(deps Dependencies) http.Handler
```

Internal helpers:
```go
func notFoundHandler(w http.ResponseWriter, r *http.Request)
func methodNotAllowedHandler(w http.ResponseWriter, r *http.Request)
```

## Connections to Other Files
- Invoked by `services/moderation-search/cmd/server/main.go` (`run`) with initialized `Verifier`, `Limiter`, `telemetry.Checker`, and domain handlers.
- Wires handlers from:
  - `services/moderation-search/internal/handler/health.go` (or `services/pkg/telemetry/health.go`)
  - `services/moderation-search/internal/handler/search.go`
  - `services/moderation-search/internal/handler/moderation.go`
  - `services/moderation-search/internal/handler/notification.go`
  - `services/moderation-search/internal/handler/audit.go` (optional resource history endpoint)
- Applies shared middlewares from:
  - `services/pkg/middleware/logging.go` (`RequestID`, `AccessLog`, `Recoverer`, `Gzip`)
  - `services/pkg/middleware/auth.go` (`Authenticate`, `RequireCompleteProfile`, `RequireRole`, `RequireAnyRole`)
  - `services/pkg/middleware/ratelimit.go` (`DefaultIPPolicy`, `IPPolicy`)
- Uses `httputil.WriteError` (`services/pkg/httputil/response.go`) for `404 not_found` and `405 method_not_allowed` fallback responses.
- Receives proxied traffic from Kong Gateway (`infra/kong/kong.yml` -> `http://moderation-search:8083`) and serves requests initiated by `frontend/src/lib/api/client.ts`.

## Endpoints / Logic Owned

### Global Middleware Stack (Order-Sensitive)
1. `middleware.RequestID()` — reads/generates `X-Request-Id` and binds it to request context and response headers.
2. `middleware.RealIP(deps.Config.Server.TrustProxy)` — extracts client IP from `X-Real-IP` / `X-Forwarded-For` only when `TRUST_PROXY=true` (Kong upstream).
3. `middleware.AccessLog(deps.Logger)` — emits structured JSON access logs (suppresses `<400` probe noise on `/healthz`/`/readyz`, never logs `Authorization` or query bodies).
4. `middleware.Recoverer(deps.Logger)` — recovers panics into sanitized `500 internal_error` JSON envelopes.
5. `cors.Handler(...)` — configures `AllowedOrigins` from `deps.Config.Server.CORSAllowedOrigins`, methods `GET/POST/PUT/PATCH/DELETE/OPTIONS`, headers `Accept/Authorization/Content-Type/X-Request-Id`, `MaxAge: 300`.
6. `middleware.Gzip(1024)` — compresses compressible JSON responses `> 1 KiB` (`PER4`).

### Route Table

| Method | Path | Middleware | Handler | Purpose |
|---|---|---|---|---|
| `GET` | `/healthz` | None | `deps.Health.LivenessHandler()` | Process liveness probe (`REL1`) |
| `GET` | `/readyz` | None | `deps.Health.ReadinessHandler()` | Dependency readiness (`postgres`, `redis`, `nats`) + `503 draining` |
| `GET` | `/api/v1/search` | `Auth + Complete + SearchIPPolicy(60/min)` | `deps.Search.Search` | Weighted FTS + trigram search & filter browse (`SRCH1-8`, `SEC4`) |
| `GET` | `/api/v1/search/suggestions` | `Auth + Complete + DefaultIPPolicy` | `deps.Search.Suggest` | Prefix course/instructor suggestions (`SRCH7`) |
| `GET` | `/api/v1/me/notifications` | `Auth + Complete + DefaultIPPolicy` | `deps.Notification.ListNotifications` | Paginated inbox (`NOTF1`, `NOTF5`) |
| `GET` | `/api/v1/me/notifications/unread-count` | `Auth + Complete + DefaultIPPolicy` | `deps.Notification.UnreadCount` | Unread bell counter (`NOTF5`) |
| `POST` | `/api/v1/me/notifications/{id}/read` | `Auth + Complete + DefaultIPPolicy` | `deps.Notification.MarkRead` | Mark one notification read (`NOTF5`) |
| `POST` | `/api/v1/me/notifications/read-all` | `Auth + Complete + DefaultIPPolicy` | `deps.Notification.MarkAllRead` | Mark all notifications read (`NOTF5`) |
| `GET` | `/api/v1/me/notification-preferences` | `Auth + Complete + DefaultIPPolicy` | `deps.Notification.GetPreferences` | Read email opt-out setting (`NOTF6`) |
| `PUT` | `/api/v1/me/notification-preferences` | `Auth + Complete + DefaultIPPolicy` | `deps.Notification.UpdatePreferences` | Update email opt-out setting (`NOTF6`) |
| `GET` | `/api/v1/me/course-follows` | `Auth + Complete + DefaultIPPolicy` | `deps.Notification.ListCourseFollows` | List followed courses (`NOTF4`) |
| `PUT` | `/api/v1/courses/{id}/follow` | `Auth + Complete + DefaultIPPolicy` | `deps.Notification.FollowCourse` | Subscribe to course publications (`NOTF4`) |
| `DELETE` | `/api/v1/courses/{id}/follow` | `Auth + Complete + DefaultIPPolicy` | `deps.Notification.UnfollowCourse` | Unsubscribe from course (`NOTF4`) |
| `GET` | `/api/v1/moderation/queue` | `Auth + Complete + Mod/Admin` | `deps.Moderation.ListQueue` | Scoped pending queue oldest-first (`MOD1`, `MOD2`) |
| `GET` | `/api/v1/moderation/resources/{id}` | `Auth + Complete + Mod/Admin` | `deps.Moderation.GetDetail` | Quarantine-safe detail, flags, reports, audit history (`CHK7`, `MOD3`) |
| `POST` | `/api/v1/moderation/resources/{id}/review` | `Auth + Complete + Mod/Admin` | `deps.Moderation.ReviewResource` | Approve/request changes/reject/hide/archive (`MOD3-7`) |
| `GET` | `/api/v1/moderation/resources/{id}/history` | `Auth + Complete + Mod/Admin` (if `deps.Audit != nil`) | `deps.Audit.GetResourceHistory` | Standalone per-resource audit history (`MOD6`) |
| `GET` | `/api/v1/admin/moderation/escalated` | `Auth + Complete + Admin` | `deps.Moderation.ListEscalatedQueue` | Pending items `> 72h` (`MOD7`) |
| `GET` | `/api/v1/admin/resources/hidden` | `Auth + Complete + Admin` | `deps.Moderation.ListHiddenResources` | Auto/mod-hidden resources (`ADM3`, `MOD5`) |
| `DELETE` | `/api/v1/admin/resources/{id}` | `Auth + Complete + Admin` | `deps.Moderation.PermanentlyDeleteResource` | Permanent removal + audit + storage delete (`ADM3`) |
| `GET` | `/api/v1/admin/no-result-queries` | `Auth + Complete + Admin` | `deps.Search.ListNoResultQueries` | Zero-result search analytics (`ADM5`, `SRCH9`) |

## DB Tables & Columns Touched
- None directly in router; `middleware.Authenticate` and `RequireCompleteProfile` resolve actor state via Redis cache and PostgreSQL (`auth.users`, `public.profiles`, `public.user_roles`, `public.moderator_scopes`). Downstream handlers/services read/write `public.resource_search_documents`, `public.search_no_results`, `public.moderation_queue`, `public.resources`, `public.audit_log`, `public.notifications`, `public.notification_preferences`, `public.course_follows`, and `public.event_outbox`.

## Error Handling
- `r.NotFound(notFoundHandler)` -> `404 not_found` JSON envelope with `request_id`.
- `r.MethodNotAllowed(methodNotAllowedHandler)` -> `405 method_not_allowed` JSON envelope with `request_id`.
- `Authenticate` -> `401 unauthorized`; `RequireCompleteProfile` -> `403 email_not_verified` / `account_suspended` / `profile_incomplete`; `RequireRole`/`RequireAnyRole` -> `403 forbidden`; `Limiter` -> `429 rate_limited` with `Retry-After`.
- Health probes bypass auth and rate limiting so Kubernetes/Docker/Kong checks never trigger `401` or `429`.

## Config / Env Vars
- Consumes via `deps.Config` (`services/pkg/config/config.go`):
  - `CORS_ALLOWED_ORIGINS`, `TRUST_PROXY` (`ServerConfig`)
  - `RATE_LIMIT_RPM` (default `60` req/min/IP for `/api/v1/search` per `SEC4`)
  - `PORT` (default `8083`, used by `cmd/server/main.go`).

## Test Notes
- Router integration/unit tests (`router_test.go`) using `httptest` and stub handlers/middlewares:
  - `GET /healthz` and `GET /readyz` succeed (`200`/`503`) without `Authorization` header even when rate limiter is tight.
  - All `/api/v1/*` routes return `401 unauthorized` without a valid Bearer token.
  - Authenticated student with incomplete profile receives `403 profile_incomplete` on `/api/v1/search` and `/api/v1/me/notifications`.
  - Authenticated complete student receives `403 forbidden` on `/api/v1/moderation/queue` and `/api/v1/admin/no-result-queries`; non-admin moderator passes `/api/v1/moderation/queue` and receives `403 forbidden` on `/api/v1/admin/resources/hidden` and `DELETE /api/v1/admin/resources/{id}`.
  - Unknown path returns `404` JSON `ErrorResponse`, wrong HTTP method returns `405` JSON `ErrorResponse`, and responses `> 1 KiB` with `Accept-Encoding: gzip` return `Content-Encoding: gzip`.
