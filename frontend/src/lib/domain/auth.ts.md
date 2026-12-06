# `frontend/src/lib/domain/auth.ts`

## Purpose and exports
Server-only `auth` module. Export `operations` with the following asynchronous methods, each
`(ctx: RequestContext, input: validated operation input): Promise<documented response DTO or void>`.
RequestContext contains requestId, verified Actor (unless public), abort signal and injected dependencies;
raw request/cookies are never stored globally. Import shared DTOs/validation, db transaction helpers,
Auth, storage, Redis and NATS only as needed. Route handlers perform HTTP serialization.

- `allowedDomains` (GET /api/v1/auth/allowed-domains): Select only active public.allowed_email_domains; exact domain hints only. Return 200 AllowedDomainsResponse. Jobs: none.
- `register` (POST /api/v1/auth/register): Validate allowed domain using app_private.is_allowed_registration_email; password >=8 with a letter and number; call Supabase Auth signUp, confirmation required. Generic response prevents enumeration. Auth owns email delivery and default Student role is assigned when profile is created. Return 202 {verification_required:true}. Jobs: none.
- `login` (POST /api/v1/auth/login): Supabase signInWithPassword; do not issue application access to an unverified account; generic invalid-credentials error. Return 200 SessionTokens. Jobs: none.
- `refreshSession` (POST /api/v1/auth/refresh): Supabase refreshSession with token rotation; no tokens in logs, cookies or URLs. Return 200 SessionTokens. Jobs: none.
- `logout` (POST /api/v1/auth/logout): Revoke supplied Supabase session through Auth API; JWT access expiry remains bounded. No global shared auth client state. Return 204. Jobs: none.
- `verifyEmail` (POST /api/v1/auth/verify): Supabase verifyOtp; confirmation links expire at 24h in Auth configuration. Email template points to the future client which posts the hash here. No redirect/page route in this backend. Return 200 SessionTokens. Jobs: none.
- `resendVerification` (POST /api/v1/auth/resend): Supabase resend signup confirmation with fixed configured redirect; generic response and strict IP limits. Return 202 {verification_required:true}. Jobs: none.
- `beforeUserCreated` (POST /api/v1/auth/hooks/before-user-created): Verify Standard Webhooks signature over raw body using SUPABASE_AUTH_HOOK_SECRET and webhook-id/timestamp/signature headers, timestamp tolerance 5m; allow extra Auth payload keys; fail closed on domain lookup error. No user JWT. Private Supabase-to-Next network only, blocked at public Kong. Return 200 {} or HookError. Jobs: none.

## Authorization and persistence
All actor identifiers come from validated JWT sub and current DB status, never request fields.
Recheck active profile, platform role, course scope and ownership inside write transactions; read endpoints
also enforce their guard. Use public table/helper names exactly as migrations define them. All SQL parameters
bound, all sorts/tables selected from compile-time allowlists; lock order consistent for concurrent operations.
Lock resource before revision/file/session and mutations; append audit within the same transaction as admin
or moderation changes. No service_role or database-owner workaround for closed grants.
Never expose signed URLs, auth.user email or storage identifiers through generic DTO spread.

## Errors, env and tests
Use AppError codes from ENDPOINTS; SQLSTATE 42501 maps forbidden, 23505 conflict, 23514 validation,
P0002 not_found; P0001 business helpers use operation-specific explicit mapping, never raw exception text.
Read config through lib/config only. Test using dependency injection and local PostgreSQL fixtures:
all operations success, every guard boundary, invalid state, rollback, repeat submissions and races;
validate exact output schemas. This module participates in >=60% API coverage across all source.

## Runtime settings

Before calling Auth verifyOtp, app_private.signup_token_current checks the configured age limit. The helper exposes a boolean and keeps Auth token columns private.
