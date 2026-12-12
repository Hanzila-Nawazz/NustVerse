import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SignJWT } from 'jose';
import { NextRequest } from 'next/server';
import { authenticate, authorize } from '@/lib/auth';
import { resetConfigForTest } from '@/lib/config';
import { getPool } from '@/lib/db';
import { operations } from '@/lib/domain/auth';
import { apiRoute } from '@/lib/http';
import { login, refresh } from '@/lib/supabase';
import { schemas } from '@/lib/validation';
import { actor, actorRow, env, id, makeDeps, otherId, result } from './helpers';

vi.mock('@/lib/db', async importOriginal => ({
  ...await importOriginal<typeof import('@/lib/db')>(),
  getPool: vi.fn(),
}));

const origin = 'http://127.0.0.1:3001';
const verifier = 'a'.repeat(43);
const challenge = 'A'.repeat(43);
const path = '/api/v1/auth/oauth/callback';
const route = { params: Promise.resolve({}) };
const profileBeforeOnboarding = actorRow({ ...actor, hasProfile: false, complete: false, roles: [] });
const query = vi.fn();
const deps = makeDeps();

function post(url: string, body: object) {
  return new NextRequest('http://local' + url, {
    method: 'POST', body: JSON.stringify(body),
    headers: { origin, 'content-type': 'application/json' },
  });
}

function accessToken(method = 'oauth') {
  return new SignJWT({
    session_id: otherId,
    amr: [{ method }],
    app_metadata: { provider: 'email', providers: ['email', 'azure'] },
    user_metadata: { email_verified: true, custom_claims: { tid: 'untrusted' } },
  }).setProtectedHeader({ alg: 'HS256' }).setIssuer(env.SUPABASE_JWT_ISSUER)
    .setAudience('authenticated').setSubject(id).setIssuedAt().setExpirationTime('5m')
    .sign(new TextEncoder().encode(env.SUPABASE_JWT_SECRET));
}

beforeEach(() => {
  for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value);
  resetConfigForTest();
  query.mockReset().mockResolvedValue(result([{ ...profileBeforeOnboarding, has_azure_identity: true }]));
  vi.mocked(getPool).mockReturnValue({ query } as unknown as ReturnType<typeof getPool>);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  resetConfigForTest();
});

describe('Microsoft OAuth routes', () => {
  const start = apiRoute('startAzureOAuth', 'Public', schemas.startAzureOAuth, operations.startAzureOAuth, deps);
  const finish = apiRoute('finishAzureOAuth', 'Public', schemas.finishAzureOAuth, operations.finishAzureOAuth, deps);

  it('constructs an S256 Azure URL for an exact configured web origin', async () => {
    const response = await start(post('/api/v1/auth/oauth/azure/start', { redirect_origin: origin, code_challenge: challenge }), route);
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    const url = new URL((await response.json()).authorize_url);
    expect(url.origin + url.pathname).toBe(env.SUPABASE_JWT_ISSUER + '/authorize');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      provider: 'azure', scopes: 'email,profile', redirect_to: origin + '/auth/callback',
      code_challenge: challenge, code_challenge_method: 's256',
    });
  });

  it.each(['https://unlisted.test', origin + '/another-path', origin + '@unlisted.test'])('rejects redirect %s', async redirect_origin => {
    const response = await start(post('/api/v1/auth/oauth/azure/start', { redirect_origin, code_challenge: challenge }), route);
    expect(response.status).toBe(422);
    expect(await response.json()).toMatchObject({ error: { code: 'oauth_redirect_not_allowed' } });
  });

  it('rejects malformed PKCE input before contacting Supabase', async () => {
    const fetcher = vi.fn();
    vi.stubGlobal('fetch', fetcher);
    const response = await finish(post(path, { code: 'auth-code', code_verifier: 'too-short' }), route);
    expect(response.status).toBe(422);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('exchanges the proof and returns the login shape without provider tokens', async () => {
    const jwt = await accessToken();
    const fetcher = vi.fn<typeof fetch>(async () => Response.json({
      access_token: jwt, refresh_token: 'refresh', expires_in: 60, provider_token: 'private-provider-token',
    }));
    vi.stubGlobal('fetch', fetcher);
    const response = await finish(post(path, { code: 'auth-code', code_verifier: verifier }), route);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      access_token: jwt, refresh_token: 'refresh', expires_in: 60, token_type: 'bearer',
      user: { id, email_verified: true },
    });
    expect(fetcher).toHaveBeenCalledExactlyOnceWith(env.SUPABASE_URL + '/auth/v1/token?grant_type=pkce', expect.objectContaining({
      method: 'POST', body: JSON.stringify({ auth_code: 'auth-code', code_verifier: verifier }),
    }));
    expect(query).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('auth_session_active'), [id, otherId]);
  });

  it('maps replayed or invalid proofs to a fresh sign-in', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ error_code: 'bad_code_verifier' }, { status: 400 })));
    const response = await finish(post(path, { code: 'auth-code', code_verifier: verifier }), route);
    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({ error: { code: 'oauth_code_invalid' } });
    expect(query).not.toHaveBeenCalled();
  });

  it.each(['email_domain_not_allowed', 'azure_tenant_not_allowed', 'email_not_verified', 'azure_identity_required'])(
    'revokes the newly exchanged session for %s without deleting accounts',
    async code => {
      query.mockResolvedValue(result([{
        ...profileBeforeOnboarding,
        has_azure_identity: code !== 'azure_identity_required',
        azure_policy_error: code === 'azure_identity_required' ? null : code,
      }]));
      const jwt = await accessToken();
      const fetcher = vi.fn<typeof fetch>()
        .mockResolvedValueOnce(Response.json({ access_token: jwt, refresh_token: 'refresh', expires_in: 60 }))
        .mockResolvedValueOnce(new Response(null, { status: 204 }));
      vi.stubGlobal('fetch', fetcher);
      const response = await finish(post(path, { code: 'auth-code', code_verifier: verifier }), route);
      expect(response.status).toBe(403);
      expect(await response.json()).toMatchObject({ error: { code } });
      expect(fetcher).toHaveBeenNthCalledWith(2, env.SUPABASE_URL + '/auth/v1/logout?scope=local', expect.objectContaining({ method: 'POST' }));
    },
  );

  it('rejects a non-OAuth code for an account with a linked Azure identity', async () => {
    const jwt = await accessToken('otp');
    vi.stubGlobal('fetch', vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ access_token: jwt, refresh_token: 'refresh', expires_in: 60 }))
      .mockResolvedValueOnce(new Response(null, { status: 204 })));
    const response = await finish(post(path, { code: 'auth-code', code_verifier: verifier }), route);
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ error: { code: 'azure_identity_required' } });
  });

  it('accepts a password sign-in to an account with a linked Azure identity only while the Azure policy passes', async () => {
    const jwt = await accessToken('password');
    const fetcher = vi.fn<typeof fetch>(async () => Response.json({
      access_token: jwt, refresh_token: 'refresh', expires_in: 60, token_type: 'bearer',
      user: { id, email_confirmed_at: '2026-12-12T00:00:00Z', app_metadata: { provider: 'azure', providers: ['azure', 'email'] } },
    }));
    vi.stubGlobal('fetch', fetcher);
    const credentials = { emails: ['x.bese24seecs@student.nust.edu.pk'], password: 'synthetic1' };
    await expect(login(credentials)).resolves.toMatchObject({ access_token: jwt, user: { id, email_verified: true } });
    query.mockResolvedValue(result([{ ...profileBeforeOnboarding, has_azure_identity: true, azure_policy_error: 'azure_tenant_not_allowed' }]));
    await expect(login(credentials)).rejects.toMatchObject({ status: 403, code: 'azure_tenant_not_allowed' });
    expect(String(fetcher.mock.calls.at(-1)?.[0])).toContain('/auth/v1/logout?scope=local');
  });

  it('keeps provider-verified sessions refreshable without an email confirmation timestamp', async () => {
    const jwt = await accessToken();
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({
      access_token: jwt, refresh_token: 'new-refresh', expires_in: 60, token_type: 'bearer',
      user: { id, app_metadata: { providers: ['azure'] } },
    })));
    await expect(refresh({ refresh_token: 'old-refresh' })).resolves.toMatchObject({
      refresh_token: 'new-refresh', user: { id, email_verified: true },
    });
  });

  it('admits a verified first request into onboarding before a profile exists', async () => {
    const jwt = await accessToken();
    const firstActor = await authenticate(new Request('http://local/api/v1/me/profile', {
      headers: { authorization: 'Bearer ' + jwt },
    }));
    expect(firstActor).toMatchObject({ emailVerified: true, hasProfile: false, complete: false, roles: [] });
    await expect(authorize(firstActor, 'Verified')).resolves.toBeUndefined();
    await expect(authorize(firstActor, 'Student')).rejects.toMatchObject({ code: 'profile_incomplete' });
  });

  it('rechecks current identity policy and revokes rejected sessions on protected requests', async () => {
    const authDeps = { ...makeDeps(), authenticate };
    const protectedRoute = apiRoute('getMyProfile', 'Token', schemas.getMyProfile, vi.fn(), authDeps);
    query.mockResolvedValue(result([{
      ...profileBeforeOnboarding, has_azure_identity: true, azure_policy_error: 'email_domain_not_allowed',
    }]));
    const jwt = await accessToken();
    const response = await protectedRoute(new NextRequest('http://local/api/v1/me/profile', {
      headers: { authorization: 'Bearer ' + jwt },
    }), route);
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ error: { code: 'email_domain_not_allowed' } });
    expect(authDeps.auth.logout).toHaveBeenCalledExactlyOnceWith(jwt);
  });
});
