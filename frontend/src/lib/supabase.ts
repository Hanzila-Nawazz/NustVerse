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
function authError(error: AuthError | null): void {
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
export async function logout(accessToken: string): Promise<void> {
  // The public Auth logout API accepts the caller JWT. No service-role/admin key is used.
  const c = getConfig();
  let response: Response;
  try { response = await fetch(`${c.SUPABASE_URL.replace(/\/$/, '')}/auth/v1/logout?scope=local`, { method: 'POST', headers: { apikey: c.SUPABASE_ANON_KEY, authorization: `Bearer ${accessToken}` }, signal: AbortSignal.timeout(c.AUTH_REQUEST_TIMEOUT) }); }
  catch { throw new AppError(503, 'dependency_unavailable'); }
  if (!response.ok) throw new AppError(response.status >= 500 ? 503 : 401, response.status >= 500 ? 'dependency_unavailable' : 'unauthorized');
}
export async function verifyEmail(input: { token_hash: string; type: 'signup' }): Promise<SessionTokens> { const { data, error } = await createAuthClient().auth.verifyOtp(input); authError(error); return tokens(data.session); }
export async function resend(input: { email: string }): Promise<{ verification_required: true }> {
  const { error } = await createAuthClient().auth.resend({ ...input, type: 'signup', options: { emailRedirectTo: getConfig().AUTH_CONFIRM_REDIRECT_URL } });
  if (error && (!error.status || error.status >= 500 || error.status === 429)) authError(error);
  return { verification_required: true };
}
export function verifyAuthHook(rawBody: string, headers: Headers): HookPayload {
  try {
    const h = Object.fromEntries(['webhook-id', 'webhook-timestamp', 'webhook-signature'].map(k => [k, headers.get(k) ?? '']));
    return hookPayloadSchema.parse(new Webhook(getConfig().SUPABASE_AUTH_HOOK_SECRET.replace(/^v1,/, '')).verify(rawBody, h));
  } catch { throw new AppError(401, 'unauthorized'); }
}
