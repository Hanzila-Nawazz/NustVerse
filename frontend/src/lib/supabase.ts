import 'server-only';
import { createClient, type SupabaseClient, type Session, type AuthError } from '@supabase/supabase-js';
import { Webhook } from 'standardwebhooks';
import { z } from 'zod';
import { getConfig } from './config';
import { AppError } from './errors';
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
function tokens(session: Session | null): SessionTokens {
  if (!session || !session.user.email_confirmed_at) throw new AppError(401, 'unauthorized');
  return { access_token: session.access_token, refresh_token: session.refresh_token, expires_in: session.expires_in, token_type: 'bearer', user: { id: session.user.id, email_verified: true } };
}
export async function register(input: { email: string; password: string }): Promise<{ verification_required: true }> {
  const { data, error } = await createAuthClient().auth.signUp({ ...input, options: { emailRedirectTo: getConfig().AUTH_CONFIRM_REDIRECT_URL } });
  // Duplicate signup is intentionally indistinguishable from accepted signup.
  if (error?.code !== 'user_already_exists') authError(error);
  if (data.session) throw new AppError(503, 'dependency_unavailable'); // GoTrue confirmation is misconfigured.
  return { verification_required: true };
}
export async function login(input: { email: string; password: string }): Promise<SessionTokens> { const { data, error } = await createAuthClient().auth.signInWithPassword(input); authError(error); return tokens(data.session); }
export async function refresh(input: { refresh_token: string }): Promise<SessionTokens> { const { data, error } = await createAuthClient().auth.refreshSession(input); authError(error); return tokens(data.session); }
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
  const code = response.status < 500 ? (await response.json().catch(() => null))?.error_code : undefined;
  if (code === 'reauthentication_needed') throw new AppError(403, 'reauthentication_required');
  if (code === 'reauthentication_not_valid') throw new AppError(403, 'reauthentication_invalid');
  if (code === 'weak_password' || code === 'same_password' || code === 'email_address_invalid') throw new AppError(422, 'validation_error');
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
