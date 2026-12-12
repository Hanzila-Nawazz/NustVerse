# `frontend/src/lib/domain/auth.ts`

## Purpose and exports
Server-only `auth` module. Export `operations` with the following asynchronous methods, each
`(ctx: RequestContext, input: validated operation input): Promise<documented response DTO or void>`.
RequestContext contains requestId, verified Actor (unless public), abort signal and injected dependencies;
raw request/cookies are never stored globally. Import shared DTOs/validation, db transaction helpers,
Auth, storage, Redis and NATS only as needed. Route handlers perform HTTP serialization.

- `allowedDomains` (GET /api/v1/auth/allowed-domains): Select only active public.allowed_email_domains; exact domain hints only. Return 200 AllowedDomainsResponse. Jobs: none.
- `register` (POST /api/v1/auth/register): Validate allowed domain using app_private.is_allowed_registration_email; call Supabase Auth signUp with a random password that is never shown, confirmation required. Register the typed address. When Auth reports an existing sign-in, schedule a password reset email to that address after the response. The response is the same in both cases. Auth owns email delivery and default Student role is assigned when profile is created. Return 202 {verification_required:true,email}. Jobs: none.
- `login` (POST /api/v1/auth/login): Supabase signInWithPassword with the typed address, then the same student's other addresses; do not issue application access to an unverified account; generic invalid-credentials error. Return 200 SessionTokens. Jobs: none.
- `startAzureOAuth` (POST /api/v1/auth/oauth/azure/start): Accept an S256 challenge and an allowed web origin. Return the Supabase Azure authorization URL with a fixed web callback path.
- `finishAzureOAuth` (POST /api/v1/auth/oauth/callback): Exchange the code and verifier, then check the current linked identity before returning SessionTokens. Onboarding uses the existing profile endpoint.
- `refreshSession` (POST /api/v1/auth/refresh): Supabase refreshSession with token rotation; no tokens in logs, cookies or URLs. Return 200 SessionTokens. Jobs: none.
- `logout` (POST /api/v1/auth/logout): Revoke the supplied Supabase session through Auth. The API rejects its access token after revocation. No global shared auth client state. Return 204. Jobs: none.
- `verifyEmail` (POST /api/v1/auth/verify). Check the runtime signup expiry, then verify a provider proof of type signup, recovery, email_change, invite or magiclink. Signup and recovery require a policy-compliant password and set it with the proof-issued session before returning tokens. Email change returns `{email_change_pending:boolean}`. Other successful flows return SessionTokens. The provider issues links to the client callback.
- `resendVerification` (POST /api/v1/auth/resend) and `requestPasswordReset` (POST /api/v1/auth/password-reset). Return uniform 202 before attempting delivery with the fixed redirect. Check signup-domain eligibility inside the deferred resend. Both mail the typed address and return it as `email`. When the student has an account but the typed address has no sign-in yet, password reset sends a signup link to it. Provider delivery outcomes stay outside the HTTP response.
- `requestEmailChange` (POST /api/v1/auth/email-change). Check the active allowlist and school lock via `app_private.assert_email_change` and `assertStudentSchool`. Return without calling Auth when the address already opens this account. A session of the student's other address gets 409 `main_address_required`. Send current and new mailbox confirmations using caller JWT. Return 202.
- `requestReauthentication` (POST /api/v1/auth/reauthenticate). Send the provider code to the current mailbox using the caller JWT. Return 202.
- `changePassword` (PATCH /api/v1/auth/password). Use the caller JWT, password and optional reauthentication nonce. GoTrue revokes other sessions. Return 204.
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

Before calling Auth verifyOtp for signup, app_private.signup_token_current checks the configured age limit. The helper exposes a boolean and keeps Auth token columns private.
