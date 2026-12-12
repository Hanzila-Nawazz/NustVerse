import 'server-only';
import { randomBytes } from 'node:crypto';
import { createClient, type SupabaseClient, type Session, type AuthError } from '@supabase/supabase-js';
import { Webhook } from 'standardwebhooks';
import { z } from 'zod';
import { getConfig } from './config';
import { AppError } from './errors';
import { loadTokenActor } from './auth';
import { getPool } from './db';
import { studentAccount } from './student-email';
import type { SessionTokens } from './contracts';
export const hookPayloadSchema = z.object({ user: z.object({ id: z.uuid(), email: z.email() }).passthrough(), metadata: z.record(z.string(), z.unknown()).optional() }).passthrough();
export type HookPayload = z.infer<typeof hookPayloadSchema>;
export function createAuthClient(): SupabaseClient {
  const c = getConfig();
  return createClient(c.SUPABASE_URL, c.SUPABASE_ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }, global: { fetch: (input, init) => fetch(input, { ...init, signal: AbortSignal.any([...(init?.signal ? [init.signal] : []), AbortSignal.timeout(c.AUTH_REQUEST_TIMEOUT)]) }) } });
}
function authError(error: Pick<AuthError, 'status' | 'code'> | null): void {
  if (!error) return;
  if (error.status === 429) throw new AppError(429, 'rate_limited', undefined, 60);
  if (!error.status || error.status >= 500) throw new AppError(503, 'dependency_unavailable');
  throw new AppError(401, 'unauthorized');
}
async function tokens(session: Session | null): Promise<SessionTokens> {
  if (!session || !session.user.email_confirmed_at) throw new AppError(401, 'unauthorized');
  return verifiedTokens(session, await studentAccount(getPool(), session.user.email) ?? session.user.id);
}
const exchangedTokens = z.object({
  access_token: z.string().min(1),
  refresh_token: z.string().min(1),
  expires_in: z.number().positive(),
});
function verifiedTokens(session: z.infer<typeof exchangedTokens>, id: string): SessionTokens {
  const { access_token, refresh_token, expires_in } = session;
  return { access_token, refresh_token, expires_in, token_type: 'bearer', user: { id, email_verified: true } };
}
async function azureTokens(session: z.infer<typeof exchangedTokens>, callback = false): Promise<SessionTokens> {
  try {
    const actor = await loadTokenActor(getPool(), session.access_token, callback);
    if (!actor.emailVerified) throw new AppError(403, 'email_not_verified');
    return verifiedTokens(session, actor.id);
  } catch (error) {
    await logout(session.access_token).catch(() => {});
    throw error;
  }
}
export async function exchangeAzureCode(input: { code: string; code_verifier: string }): Promise<SessionTokens> {
  const c = getConfig();
  const url = `${c.SUPABASE_URL.replace(/\/$/, '')}/auth/v1/token?grant_type=pkce`;
  let response: Response;
  try {
    response = await fetch(url, {
      method: 'POST',
      cache: 'no-store',
      headers: { apikey: c.SUPABASE_ANON_KEY, 'content-type': 'application/json' },
      body: JSON.stringify({ auth_code: input.code, code_verifier: input.code_verifier }),
      signal: AbortSignal.timeout(c.AUTH_REQUEST_TIMEOUT),
    });
  } catch { throw new AppError(503, 'dependency_unavailable'); }
  if (!response.ok) {
    if (response.status < 500 && response.status !== 429) throw new AppError(401, 'oauth_code_invalid');
    authError({ status: response.status, code: undefined });
  }
  const session = exchangedTokens.safeParse(await response.json().catch(() => null));
  if (!session.success) throw new AppError(503, 'dependency_unavailable');
  return azureTokens(session.data, true);
}
/** `exists` is for the server only: it must never change the HTTP response. */
export async function register(input: { email: string }): Promise<{ exists: boolean }> {
  // Auth requires a password at sign-up. This one is never shown or stored; verifyEmail replaces it.
  const password = `${randomBytes(32).toString('base64url')}aA1!`;
  const { data, error } = await createAuthClient().auth.signUp({ ...input, password, options: { emailRedirectTo: getConfig().AUTH_CONFIRM_REDIRECT_URL } });
  // Duplicate signup is intentionally indistinguishable from accepted signup.
  if (error?.code !== 'user_already_exists') authError(error);
  if (data.session) throw new AppError(503, 'dependency_unavailable'); // GoTrue confirmation is misconfigured.
  // GoTrue hides a confirmed account behind a fake user that has no identities.
  return { exists: error?.code === 'user_already_exists' || data.user?.identities?.length === 0 };
}
/** Addresses of one student, typed one first. The next is tried only when this password does not open the previous one. */
export async function login(input: { emails: string[]; password: string }): Promise<SessionTokens> {
  for (const [index, email] of input.emails.entries()) {
    const { data, error } = await createAuthClient().auth.signInWithPassword({ email, password: input.password });
    const wrong = error?.code === 'invalid_credentials' || error?.code === 'email_not_confirmed';
    if (wrong && index < input.emails.length - 1) continue;
    authError(error);
    return sessionTokens(data.session);
  }
  throw new AppError(401, 'unauthorized');
}
export async function refresh(input: { refresh_token: string }): Promise<SessionTokens> {
  const { data, error } = await createAuthClient().auth.refreshSession(input);
  authError(error);
  return sessionTokens(data.session);
}
/** Accounts with a linked Microsoft identity must pass the Azure policy for every sign-in method. */
async function sessionTokens(session: Session | null): Promise<SessionTokens> {
  if (session?.user.identities?.some(({ provider }) => provider === 'azure')
    || session?.user.app_metadata?.providers?.includes('azure')
    || session?.user.app_metadata?.provider === 'azure') return azureTokens(session);
  return tokens(session);
}
async function bearerRequest(accessToken: string, path: string, method: string, body?: object, redirect?: string): Promise<void> {
  const c = getConfig();
  const url = new URL(`${c.SUPABASE_URL.replace(/\/$/, '')}/auth/v1/${path}`);
  if (redirect) url.searchParams.set('redirect_to', redirect);
  let response: Response;
  try {
    response = await fetch(url.toString(), {
      method,
      cache: 'no-store',
      headers: { apikey: c.SUPABASE_ANON_KEY, authorization: `Bearer ${accessToken}`, ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(c.AUTH_REQUEST_TIMEOUT),
    });
  }
  catch { throw new AppError(503, 'dependency_unavailable'); }
  if (response.ok) return;
  const failure = response.status < 500 ? await response.json().catch(() => null) : null;
  const code = failure?.error_code;
  if (code === 'reauthentication_needed') throw new AppError(403, 'reauthentication_required');
  if (code === 'reauthentication_not_valid') throw new AppError(403, 'reauthentication_invalid');
  if (code === 'weak_password') throw new AppError(422, failure.weak_password?.reasons?.includes('pwned') ? 'password_leaked' : 'password_weak');
  if (code === 'same_password') throw new AppError(422, 'password_unchanged');
  if (code === 'email_address_invalid') throw new AppError(422, 'validation_error');
  if (code === 'email_exists' || code === 'user_already_exists') throw new AppError(409, 'email_unavailable');
  authError({ status: response.status, code });
}
export async function logout(accessToken: string): Promise<void> {
  await bearerRequest(accessToken, 'logout?scope=local', 'POST');
}
type LinkProof = { token_hash: string; type: 'signup' | 'recovery' | 'email_change' | 'invite' | 'magiclink' };
export async function verifyEmail(input: LinkProof): Promise<SessionTokens | { email_change_pending: boolean }> {
  const { data, error } = await createAuthClient().auth.verifyOtp(input);
  authError(error);
  if (input.type === 'email_change') return { email_change_pending: !data.session };
  return tokens(data.session);
}
export async function resend(input: { email: string }): Promise<void> {
  const { error } = await createAuthClient().auth.resend({ ...input, type: 'signup', options: { emailRedirectTo: getConfig().AUTH_CONFIRM_REDIRECT_URL } });
  if (error && (!error.status || error.status >= 500 || error.status === 429)) authError(error);
}
export async function requestPasswordReset(email: string): Promise<void> {
  const { error } = await createAuthClient().auth.resetPasswordForEmail(email, { redirectTo: getConfig().AUTH_CONFIRM_REDIRECT_URL });
  if (error && (!error.status || error.status >= 500 || error.status === 429)) authError(error);
}
export async function requestEmailChange(accessToken: string, email: string): Promise<void> {
  await bearerRequest(accessToken, 'user', 'PUT', { email }, getConfig().AUTH_CONFIRM_REDIRECT_URL);
}
export async function requestReauthentication(accessToken: string): Promise<void> {
  await bearerRequest(accessToken, 'reauthenticate', 'GET');
}
export async function changePassword(accessToken: string, input: { password: string; nonce?: string }): Promise<void> {
  await bearerRequest(accessToken, 'user', 'PUT', input);
}
export function verifyAuthHook(rawBody: string, headers: Headers): HookPayload {
  try {
    const h = Object.fromEntries(['webhook-id', 'webhook-timestamp', 'webhook-signature'].map(k => [k, headers.get(k) ?? '']));
    return hookPayloadSchema.parse(new Webhook(getConfig().SUPABASE_AUTH_HOOK_SECRET.replace(/^v1,/, '')).verify(rawBody, h));
  } catch { throw new AppError(401, 'unauthorized'); }
}
