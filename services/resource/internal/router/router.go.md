# `services/resource/internal/router/router.go`

## Purpose
Constructs the Chi HTTP router (`http.Handler`) for the `resource` microservice (`UPL1-8`, `RES1-7`, `MOD5`, `CHK7`, `PER4`, `SEC3-6`). Applies the global middleware pipeline (correlation ID, trusted real-IP resolution, structured JSON access logging, panic recovery, CORS, and >1 KB gzip compression), exposes unauthenticated `/healthz` and `/readyz` probes outside authentication and rate limiting, mounts all `/api/v1` contribution-authoring, upload-session, published-resource, clean-download, and student-interaction routes behind Supabase JWT authentication, active/complete profile verification, and Redis IP/actor rate limiting, and returns standardized `httputil` JSON errors on `404`/`405`.


## Imports
- `log/slog`
- `net/http`
- `time`
- `github.com/go-chi/chi/v5`
- `github.com/go-chi/cors`
- `github.com/nustverse/nustverse/services/pkg/config`
- `github.com/nustverse/nustverse/services/pkg/httputil`
- `github.com/nustverse/nustverse/services/pkg/middleware`
- `github.com/nustverse/nustverse/services/pkg/telemetry`
- `github.com/nustverse/nustverse/services/resource/internal/handler`

## Exports
```go
package router

type Dependencies struct {
	Config      config.Config
	Logger      *slog.Logger
	Verifier    *middleware.Verifier
	Limiter     *middleware.Limiter
	Health      *telemetry.Checker
	Upload      *handler.UploadHandler
	Resource    *handler.ResourceHandler
	Interaction *handler.InteractionHandler
	Draft       *handler.DraftHandler    // optional legacy split handler; nil when UploadHandler owns draft/metadata routes
	Download    *handler.DownloadHandler // optional legacy split handler; nil when ResourceHandler owns CreateDownloadURL
}

func New(deps Dependencies) http.Handler
```

Internal helpers:
```go
func notFoundHandler(w http.ResponseWriter, r *http.Request)
func methodNotAllowedHandler(w http.ResponseWriter, r *http.Request)
```

## Connections to Other Files
- Invoked by `services/resource/cmd/server/main.go` (`run`) with initialized `Verifier`, `Limiter`, `telemetry.Checker`, and domain handlers (also referenced by legacy `services/resource/cmd/main.go`).
- Wires handlers from:
  - `services/resource/internal/handler/health.go` / `services/pkg/telemetry/health.go`
  - `services/resource/internal/handler/upload.go` (and optional `services/resource/internal/handler/draft.go`)
  - `services/resource/internal/handler/resource.go` (and optional `services/resource/internal/handler/download.go`)
  - `services/resource/internal/handler/interaction.go`
- Applies shared middlewares from:
  - `services/pkg/middleware/logging.go` (`RequestID`, `AccessLog`, `Recoverer`, `Gzip`)
  - `services/pkg/middleware/auth.go` (`Authenticate`, `RequireCompleteProfile`)
  - `services/pkg/middleware/ratelimit.go` (`DefaultIPPolicy`, `ActorOrIPPolicy`)
- Uses `httputil.WriteError` (`services/pkg/httputil/response.go`) for `404 not_found` and `405 method_not_allowed` fallback responses.
- Receives proxied traffic from Kong Gateway (`infra/kong/kong.yml` -> `http://resource:8082`) and serves requests initiated by `frontend/src/lib/api/client.ts`.

## Endpoints / Logic Owned

### Global Middleware Stack (Order-Sensitive)
1. `middleware.RequestID()` ; reads/generates `X-Request-Id` and stores it in request context + response header.
2. `middleware.RealIP(deps.Config.Server.TrustProxy)` ; trusts `X-Real-IP` / `X-Forwarded-For` only when `TRUST_PROXY=true` (behind Kong).
3. `middleware.AccessLog(deps.Logger)` ; emits structured JSON access logs (`method`, `path`, `status`, `duration_ms`, `bytes`, `request_id`, `actor_id`), suppresses `<400` probe noise on `/healthz`/`/readyz`, and never logs `Authorization` headers or presigned storage URLs (`SEC7`).
4. `middleware.Recoverer(deps.Logger)` ; recovers panics into sanitized `500 internal_error` JSON responses.
5. `cors.Handler(...)` ; restricts `AllowedOrigins` from `deps.Config.Server.CORSAllowedOrigins`, methods `GET/POST/PUT/PATCH/DELETE/OPTIONS`, headers `Accept/Authorization/Content-Type/Idempotency-Key/X-Request-Id`, `MaxAge: 300`.
6. `middleware.Gzip(1024)` ; compresses compressible JSON responses `> 1 KiB` (`PER4`).

### Route Table

| Method | Path | Middleware | Handler | Purpose |
|---|---|---|---|---|
| `GET` | `/healthz` | None | `deps.Health.LivenessHandler()` | Process liveness probe (`REL1`) |
| `GET` | `/readyz` | None | `deps.Health.ReadinessHandler()` | Dependency readiness (`postgres`, `redis`, `nats`) + `503 draining` |
| `GET` | `/api/v1/me/upload-quota` | `Auth + Complete + DefaultIPPolicy` | `deps.Upload.GetMyQuota` (or `deps.Draft.GetMyQuota`) | Daily new-upload quota (`UPL8`) |
| `GET` | `/api/v1/me/resources` | `Auth + Complete + DefaultIPPolicy` | `deps.Upload.ListMyContributions` (or `deps.Draft.ListMyContributions`) | Uploader's contributions list (`UPL5`, `PER4`) |
| `GET` | `/api/v1/me/bookmarks` | `Auth + Complete + DefaultIPPolicy` | `deps.Interaction.ListMyBookmarks` | Paginated bookmarked resources (`RES4`, `PER4`) |
| `POST` | `/api/v1/resources/drafts` | `Auth + Complete + DefaultIPPolicy` | `deps.Upload.CreateDraft` (or `deps.Draft.CreateDraft`) | Create contribution draft (`UPL1`, `UPL5`, `UPL6`) |
| `GET` | `/api/v1/resources/{id}/manage` | `Auth + Complete + DefaultIPPolicy` | `deps.Upload.GetMyContribution` (or `deps.Draft.GetMyContribution`) | Owner contribution inspection (`UPL5`, `UPL6`) |
| `PATCH` | `/api/v1/resources/{id}/draft` | `Auth + Complete + DefaultIPPolicy` | `deps.Upload.UpdateDraft` (or `deps.Draft.UpdateDraft`) | Update draft/changes-requested fields (`UPL5`, `UPL6`) |
| `DELETE` | `/api/v1/resources/{id}/draft` | `Auth + Complete + DefaultIPPolicy` | `deps.Upload.DeleteDraft` (or `deps.Draft.DeleteDraft`) | Delete draft + purge quarantine blobs (`UPL5`) |
| `PATCH` | `/api/v1/resources/{id}/metadata` | `Auth + Complete + DefaultIPPolicy` | `deps.Upload.EditMetadata` (or `deps.Draft.EditMetadata`) | Owner metadata edit without unpublishing (`UPL7`) |
| `POST` | `/api/v1/resources/{id}/revisions` | `Auth + Complete + DefaultIPPolicy` | `deps.Upload.CreateRevision` | Create files or link revision (`UPL2`, `UPL3`, `UPL7`) |
| `POST` | `/api/v1/resources/{id}/revisions/{revisionId}/upload-urls` | `Auth + Complete + DefaultIPPolicy` | `deps.Upload.CreateUploadSession` | Mint `<=10m` quarantine presigned PUT (`UPL4`) |
| `POST` | `/api/v1/resources/{id}/revisions/{revisionId}/files/{fileId}/complete` | `Auth + Complete + DefaultIPPolicy` | `deps.Upload.CompleteFileUpload` | Verify uploaded bytes in quarantine (`UPL4`) |
| `DELETE` | `/api/v1/resources/{id}/revisions/{revisionId}/files/{fileId}` | `Auth + Complete + DefaultIPPolicy` | `deps.Upload.RemoveDraftFile` | Remove unsubmitted revision file slot (`UPL2`) |
| `POST` | `/api/v1/resources/{id}/submit` | `Auth + Complete + DefaultIPPolicy` | `deps.Upload.Submit` | Idempotent submit + check-job enqueue (`UPL1`, `UPL8`) |
| `GET` | `/api/v1/resources/{id}` | `Auth + Complete + DefaultIPPolicy` | `deps.Resource.GetResource` | Resource detail + counts + caller flags (`RES1`) |
| `GET` | `/api/v1/resources/{id}/related` | `Auth + Complete + DefaultIPPolicy` | `deps.Resource.ListRelated` | Same-course related resources (`RES7`) |
| `POST` | `/api/v1/resources/{id}/files/{fileId}/download-url` | `Auth + Complete + ActorOrIPPolicy("download_sign", 60, 1m)` | `deps.Resource.CreateDownloadURL` (or `deps.Download.CreateDownloadURL`) | Audit + mint `<=5m` clean presigned URL (`RES2`, `RES3`, `CHK7`) |
| `PUT` | `/api/v1/resources/{id}/bookmark` | `Auth + Complete + DefaultIPPolicy` | `deps.Interaction.AddBookmark` | Idempotent add bookmark (`RES4`) |
| `DELETE` | `/api/v1/resources/{id}/bookmark` | `Auth + Complete + DefaultIPPolicy` | `deps.Interaction.RemoveBookmark` | Idempotent remove bookmark (`RES4`) |
| `PUT` | `/api/v1/resources/{id}/helpful` | `Auth + Complete + DefaultIPPolicy` | `deps.Interaction.AddHelpfulVote` | Reversible helpful vote (`RES5`) |
| `DELETE` | `/api/v1/resources/{id}/helpful` | `Auth + Complete + DefaultIPPolicy` | `deps.Interaction.RemoveHelpfulVote` | Remove helpful vote (`RES5`) |
| `POST` | `/api/v1/resources/{id}/reports` | `Auth + Complete + DefaultIPPolicy` | `deps.Interaction.CreateReport` | Report resource + 3-report auto-hide (`RES6`, `MOD5`) |


## DB Tables & Columns Touched
- None directly in router; `middleware.Authenticate` and `RequireCompleteProfile` resolve actor state via Redis cache and PostgreSQL (`auth.users`, `public.profiles`, `public.user_roles`). Downstream handlers/services/repositories access `public.resources`, `public.resource_revisions`, `public.resource_files`, `public.resource_tags`, `public.tags`, `public.upload_sessions`, `public.upload_daily_usage`, `public.resource_submissions`, `public.file_check_jobs`, `public.bookmarks`, `public.helpful_votes`, `public.resource_reports`, `public.resource_downloads`, `public.catalogue_requests`, `public.audit_log`, `public.event_outbox`, `public.resource_search_documents`, and `public.platform_settings`.

## Error Handling
- `r.NotFound(notFoundHandler)` -> `404 not_found` JSON `ErrorResponse` with `request_id`.
- `r.MethodNotAllowed(methodNotAllowedHandler)` -> `405 method_not_allowed` JSON `ErrorResponse` with `request_id`.
- `Authenticate` -> `401 unauthorized`; `RequireCompleteProfile` -> `403 email_not_verified` / `account_suspended` / `profile_incomplete`; `DefaultIPPolicy` & `ActorOrIPPolicy` -> `429 rate_limited` with `Retry-After`.
- Health probes bypass authentication and rate limiting so orchestrators and Kong never receive `401` or `429`.

## Config / Env Vars
- Consumes via `deps.Config` (`services/pkg/config/config.go`):
  - `CORS_ALLOWED_ORIGINS`, `TRUST_PROXY` (`ServerConfig`)
  - `RATE_LIMIT_RPM` (`RedisConfig` default IP policy; download presigning enforces `60 req/min` via `ActorOrIPPolicy`)
  - `PORT` (default `8082`, used by `cmd/server/main.go`).

## Test Notes
- Router unit/integration tests (`router_test.go` using `httptest` and stub handlers/middlewares):
  - `GET /healthz` and `GET /readyz` succeed (`200`/`503`) without `Authorization` header even when rate limits are exhausted.
  - All `/api/v1/*` routes return `401 unauthorized` when Bearer token is missing or invalid.
  - Authenticated user with incomplete profile or unverified email receives `403 profile_incomplete` / `403 email_not_verified` across `/api/v1/me/upload-quota`, `/api/v1/resources/{id}`, and `/api/v1/resources/drafts`.
  - Unknown route returns `404` JSON `ErrorResponse`, wrong method (e.g., `GET /api/v1/resources/{id}/submit`) returns `405`, and responses `> 1 KiB` with `Accept-Encoding: gzip` return `Content-Encoding: gzip`.
  - Bursting `POST /api/v1/resources/{id}/files/{fileId}/download-url` past 60/min returns `429 rate_limited` with `Retry-After`.
