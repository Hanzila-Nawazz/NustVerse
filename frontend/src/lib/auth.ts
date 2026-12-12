import 'server-only';
import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey, type JWTVerifyOptions } from 'jose';
import { z } from 'zod';
import type { RoleCode, ModeratorScope } from './contracts';
import type { Querier } from './db';
import { getPool } from './db';
import { getConfig } from './config';
import { AppError, AzurePolicyError } from './errors';
export { invalidateActor } from './redis';
export type Guard = 'Public' | 'Token' | 'Verified' | 'Student' | 'Owner' | 'Reviewer' | 'Admin' | 'Appeal' | 'Internal' | 'Hook';
export interface Actor { id: string; emailVerified: boolean; complete: boolean; suspended: boolean; hasProfile: boolean; roles: RoleCode[]; scopes: ModeratorScope[] }
let jwks: { url: string; resolver: JWTVerifyGetKey } | undefined;
export async function loadActor(tx: Querier, sub: string, sessionId?: string, requireAzure = false): Promise<Actor> {
  const { rows } = await tx.query(`SELECT u.id, u.email_confirmed_at IS NOT NULL AS verified,
    a.policy_error AS azure_policy_error, a.present AS has_azure_identity,
    p.id IS NOT NULL AS has_profile, p.programme_id IS NOT NULL AND p.admission_year IS NOT NULL AS complete,
    p.suspended_at IS NOT NULL AS suspended,
    ARRAY(SELECT role_code FROM public.user_roles WHERE user_id=u.id ORDER BY role_code) AS roles,
    coalesce((SELECT jsonb_agg(jsonb_build_object('programme_id',s.programme_id,'programme_name',g.name,'admission_year',s.admission_year,'assigned_at',s.assigned_at) ORDER BY s.programme_id,s.admission_year)
      FROM public.moderator_scopes s JOIN public.programmes g ON g.id=s.programme_id WHERE s.user_id=u.id),'[]'::jsonb) AS scopes
    FROM app_private.auth_user($1) u LEFT JOIN public.profiles p ON p.id=u.id
    LEFT JOIN LATERAL (SELECT true AS present, policy_error FROM app_private.azure_account(u.id)) a ON true
    WHERE $2::uuid IS NULL OR app_private.auth_session_active(u.id, $2)`, [sub, sessionId ?? null]);
  const row = rows[0];
  if (!row) throw new AppError(401, 'unauthorized');
  if (requireAzure && !row.has_azure_identity) throw new AzurePolicyError('azure_identity_required');
  if (row.azure_policy_error) throw new AzurePolicyError(row.azure_policy_error);
  return { id: row.id, emailVerified: row.verified, complete: row.complete, suspended: row.suspended, hasProfile: row.has_profile, roles: row.roles, scopes: row.scopes };
}
export async function authenticate(req: Request): Promise<Actor> {
  const header = req.headers.get('authorization') ?? '';
  if (!/^Bearer [\w.-]+$/i.test(header)) throw new AppError(401, 'unauthorized');
  return loadTokenActor(getPool(), header.slice(7));
}
const authClaims = z.object({
  sub: z.uuid(),
  session_id: z.uuid(),
  amr: z.array(z.object({ method: z.string() })).optional(),
  app_metadata: z.object({ provider: z.string().optional(), providers: z.array(z.string()).optional() }).optional(),
});
export async function loadTokenActor(db: Querier, token: string, azureCallback = false): Promise<Actor> {
  const c = getConfig();
  let claims: z.infer<typeof authClaims>;
  try {
    const options: JWTVerifyOptions = {
      issuer: c.SUPABASE_JWT_ISSUER,
      audience: c.SUPABASE_JWT_AUDIENCE,
      requiredClaims: ['exp', 'sub', 'iat'],
    };
    let payload;
    if (c.SUPABASE_JWKS_URL) {
      if (!jwks || jwks.url !== c.SUPABASE_JWKS_URL) {
        const remote = createRemoteJWKSet(new URL(c.SUPABASE_JWKS_URL), {
          timeoutDuration: c.AUTH_REQUEST_TIMEOUT,
          cacheMaxAge: c.JWKS_CACHE_TTL,
          cooldownDuration: 1000,
        });
        jwks = { url: c.SUPABASE_JWKS_URL, resolver: (protectedHeader, jws) => {
          if (typeof protectedHeader.kid !== 'string' || !protectedHeader.kid) throw new Error('JWT key ID required');
          return remote(protectedHeader, jws);
        } };
      }
      ({ payload } = await jwtVerify(token, jwks.resolver, { ...options, algorithms: c.SUPABASE_JWT_ALGORITHMS }));
    } else {
      if (c.APP_ENV !== 'local' || !c.SUPABASE_JWT_SECRET) throw new Error('Asymmetric key required');
      ({ payload } = await jwtVerify(token, new TextEncoder().encode(c.SUPABASE_JWT_SECRET), { ...options, algorithms: ['HS256'] }));
    }
    claims = authClaims.parse(payload);
  } catch { throw new AppError(401, 'unauthorized'); }
  const oauthSession = claims.amr?.some(({ method }) => method === 'oauth');
  if (azureCallback && !oauthSession) throw new AzurePolicyError('azure_identity_required');
  const metadata = claims.app_metadata;
  return loadActor(db, claims.sub, claims.session_id,
    oauthSession || metadata?.provider === 'azure' || metadata?.providers?.includes('azure'));
}
export async function authorize(actor: Actor | undefined, guard: Guard): Promise<void> {
  if (['Public', 'Internal', 'Hook'].includes(guard)) return;
  if (!actor) throw new AppError(401, 'unauthorized');
  if (guard === 'Token') return;
  if (!actor.emailVerified) throw new AppError(403, 'email_not_verified');
  if (guard === 'Appeal') { if (!actor.hasProfile) throw new AppError(403, 'profile_incomplete'); return; }
  if (actor.suspended) throw new AppError(403, 'account_suspended');
  if (guard === 'Verified') return;
  if (!actor.complete || !actor.roles.includes('student')) throw new AppError(403, 'profile_incomplete');
  if (guard === 'Admin' && !actor.roles.includes('administrator')) throw new AppError(403, 'forbidden');
  if (guard === 'Reviewer' && !actor.roles.includes('administrator') && !(actor.roles.includes('moderator') && actor.scopes.length)) throw new AppError(403, 'forbidden');
}
export async function requireOwner(tx: Querier, actor: Actor, resourceId: string, revisionId?: string, fileId?: string): Promise<void> {
  await authorize(await loadActor(tx, actor.id), 'Owner');
  const result = await tx.query(`SELECT r.id FROM public.resources r WHERE r.id=$1 AND r.uploader_id=$2
    AND ($3::uuid IS NULL OR EXISTS(SELECT 1 FROM public.resource_revisions v WHERE v.id=$3 AND v.resource_id=r.id
      AND ($4::uuid IS NULL OR EXISTS(SELECT 1 FROM public.resource_files f WHERE f.id=$4 AND f.revision_id=v.id))))`, [resourceId, actor.id, revisionId ?? null, fileId ?? null]);
  if (!result.rows.length || (fileId && !revisionId)) throw new AppError(404, 'not_found');
}
export async function requireReviewer(tx: Querier, actor: Actor, resourceId: string): Promise<void> {
  await authorize(await loadActor(tx, actor.id), 'Reviewer');
  const result = await tx.query(`SELECT r.id FROM public.resources r JOIN public.course_offerings o ON o.id=r.offering_id
    WHERE r.id=$1 AND (app_private.has_role($2,'administrator') OR app_private.can_moderate_course($2,o.course_id))`, [resourceId, actor.id]);
  if (!result.rows.length) throw new AppError(404, 'not_found');
}
