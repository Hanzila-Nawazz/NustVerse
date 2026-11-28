# `services/identity-catalogue/internal/handler/auth_hook.go`

## Purpose
Implements the internal HTTP webhook handler for Supabase Auth's Before User Created hook (`AUTH1`, `SEC1`, `SEC7`, `docs/database/hosted-deployment.md`). Enforces the `public.allowed_email_domains` allowlist before Supabase creates an `auth.users` row, closing direct sign-up bypasses against Supabase Auth. Mounted behind `middleware.RequireAuthHookSecret` in `router.go`.

## Imports
- `context`
- `encoding/json`
- `log/slog`
- `net/http`
- `strings`
- `github.com/nustverse/nustverse/services/pkg/httputil`

## Exported Structs, Interfaces & Functions
```go
package handler

type AuthDomainChecker interface {
	IsAllowedRegistrationEmail(ctx context.Context, email string) (bool, error)
}

type BeforeUserCreatedRequest struct {
	User struct {
		ID    string `json:"id"`
		Email string `json:"email"`
	} `json:"user"`
	Metadata json.RawMessage `json:"metadata,omitempty"`
}

type HookErrorPayload struct {
	Error struct {
		HTTPCode int    `json:"http_code"`
		Message  string `json:"message"`
	} `json:"error"`
}

type AuthHookHandler struct {
	checker AuthDomainChecker
	logger  *slog.Logger
}

func NewAuthHookHandler(checker AuthDomainChecker, logger *slog.Logger) *AuthHookHandler
func (h *AuthHookHandler) BeforeUserCreated(w http.ResponseWriter, r *http.Request)
```

Internal helpers:
```go
func writeHookRejection(w http.ResponseWriter, status int, message string)
func emailDomainOnly(email string) string
```

## Connections to Other Files
- Registered at `POST /internal/auth/hooks/before-user-created` in `services/identity-catalogue/internal/router/router.go` behind `middleware.RequireAuthHookSecret` (`services/pkg/middleware/auth.go`) and `DefaultIPPolicy` (`services/pkg/middleware/ratelimit.go`).
- Constructed in `services/identity-catalogue/cmd/server/main.go`, receiving `*service.CatalogueService` (which satisfies `AuthDomainChecker` alongside `service.CatalogueServicer` in `services/identity-catalogue/internal/service/catalogue.go`).
- Calls `IsAllowedRegistrationEmail` in `services/identity-catalogue/internal/service/catalogue_service.go` -> `services/identity-catalogue/internal/repository/catalogue_repo.go`, which executes `app_private.is_allowed_registration_email` (`20261125000800`).
- Uses `httputil.WriteJSON` and `httputil.RequestIDFromContext` from `services/pkg/httputil/response.go`.
- Configured via `SUPABASE_AUTH_HOOK_SECRET` in `services/pkg/config/config.go` (`services/identity-catalogue/internal/config/config.go`).

## Endpoints / Logic Owned
- **`POST /internal/auth/hooks/before-user-created` (`BeforeUserCreated`)**:
  - Validates `Content-Type` starts with `application/json` (`415` hook rejection if invalid).
  - Bounds request body via `http.MaxBytesReader(w, r.Body, 64<<10)` (64 KiB) and decodes `BeforeUserCreatedRequest` *without* `DisallowUnknownFields()` so additional Supabase Auth `user` and `metadata` fields do not cause false decode failures.
  - Trims `req.User.Email`; if empty, returns `400` hook rejection (`"Email address is required"`).
  - Calls `h.checker.IsAllowedRegistrationEmail(r.Context(), req.User.Email)`.
  - If `allowed == false`: logs domain-only telemetry (`emailDomainOnly(email)` — never logs full student email addresses per `SEC7`) and returns `403 Forbidden` with Supabase Auth hook error schema `{"error": {"http_code": 403, "message": "Registration is restricted to approved NUST email domains"}}`, instructing Supabase Auth to abort user creation.
  - If `allowed == true`: returns `200 OK` with `{}` (`struct{}{}`).

## Data / DB Tables & Functions Touched
- Indirectly reads `public.allowed_email_domains` (`domain`, `is_active`) by invoking `app_private.is_allowed_registration_email(text)` (`20261125000800`) via `CatalogueService` -> `CatalogueRepo`.
- Never writes to `auth.users` or `public.profiles`.

## Error Handling
- **Supabase Webhook Error Contract**: Uses `writeHookRejection` (`HookErrorPayload`: `{"error": {"http_code": <status>, "message": "..."}}`) rather than `httputil.ErrorResponse` because Supabase Auth's Before User Created hook specifically parses `error.http_code` and `error.message` to reject signups.
- **Fail-Closed Policy (`AUTH1`)**: Any database or service error from `IsAllowedRegistrationEmail` logs `h.logger.Error` (with `request_id` from `httputil.RequestIDFromContext`) and responds with `500 Internal Server Error` hook rejection (`"Unable to verify registration email domain"`), ensuring disallowed emails are never admitted during transient DB outages.
- Oversized bodies (`*http.MaxBytesError`) return `413`; malformed JSON returns `400`.
- Secret verification failures are handled upstream by `middleware.RequireAuthHookSecret` (`401 unauthorized`) before reaching this handler.

## Config / Env
- Protected by `SUPABASE_AUTH_HOOK_SECRET` enforced in `services/identity-catalogue/internal/router/router.go` (`config.AuthConfig.AuthHookSecret` loaded by `services/pkg/config/config.go` / `services/identity-catalogue/internal/config/config.go`).

## Test Notes
- Handler unit tests (`auth_hook_test.go`) with mock `AuthDomainChecker` and `httptest`:
  - Allowed domain (`student@seecs.edu.pk`) with extra Supabase `user` metadata fields returns `200 OK` `{}`.
  - Disallowed domain (`user@gmail.com`) returns `403` with `HookErrorPayload.Error.HTTPCode == 403`.
  - Empty `user.email` returns `400`; malformed JSON returns `400`.
  - Upstream checker error fails closed with `500` (never `200`).
  - Verify logs emit domain only (`seecs.edu.pk`) and never the local-part email address.
