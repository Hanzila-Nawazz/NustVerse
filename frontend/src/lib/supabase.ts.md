# `frontend/src/lib/supabase.ts`

## Exports and dependencies
Import server-only, @supabase/supabase-js and standardwebhooks. Export createAuthClient():SupabaseClient,
register(input):Promise<{exists:boolean}>, login({email,password,fallbackEmail?}):Promise<SessionTokens>,
exchangeAzureCode(input):Promise<SessionTokens>, refresh(input):Promise<SessionTokens>, logout(accessToken):Promise<void>, verifyEmail(input):Promise<SessionTokens | {email_change_pending:boolean}>,
resend(input):Promise<void>, requestPasswordReset(email), requestEmailChange(accessToken,email),
requestReauthentication(accessToken) and changePassword(accessToken,{password,nonce?}), verifyAuthHook(rawBody:string,headers:Headers):HookPayload.
Use SUPABASE_URL and server-only SUPABASE_ANON_KEY; auth persistSession=false, autoRefreshToken=false,
detectSessionInUrl=false. New client for session-affecting calls, no shared mutable user session.
Server injects fixed configured confirmation redirect, never trusts client redirect. Expose only token fields
in SessionTokens; no cookies means bearer-only API and no implicit CSRF session. Verify hook signature using
standardwebhooks with raw bytes/string and webhook-id/timestamp/signature, max age 5m; compare at constant time
through library. Secret in env uses library-required format. No invented X-Supabase-Hook-Secret protocol.
GoTrue settings enforce confirmation, password policy and 24h link expiry even on direct signup. Direct
signup is domain-restricted by Before User Created hook; deployment must wire private reachability first.
No application password storage and no SUPABASE_SERVICE_ROLE_KEY. Tests mock transport with no network:
registration enumeration protection, policy rejection, expired verification, refresh rotation/logout,
concurrent client isolation, valid/invalid/old hook signatures, extra provider fields and fail-closed DB.

Use the caller or proof-issued JWT for the authenticated provider calls. Auth updates a password and
revokes other sessions in the same provider operation. A first email-change confirmation can succeed
without a session. Keep Auth responses and credential-bearing fields out of logs.

`register` reports `exists` when Auth hides a confirmed account (a fake user without identities, or
`user_already_exists`). Use it on the server only; never put it in a response. `login` tries
`fallbackEmail` only after `invalid_credentials` or `email_not_confirmed`. Login and refresh send accounts
with a linked Azure identity through `loadTokenActor`, so the Azure policy applies to password sessions too.
