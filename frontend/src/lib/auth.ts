import 'server-only';
import { createRemoteJWKSet, decodeJwt, jwtVerify, type JWTVerifyGetKey, type JWTVerifyOptions } from 'jose';
import { z } from 'zod';
import type { RoleCode, ModeratorScope, RoleModule, RolePermission } from './contracts';
import type { Querier } from './db';
import { getPool } from './db';
import { getConfig } from './config';
import { AppError, AzurePolicyError } from './errors';
export { invalidateActor } from './redis';
export type Guard = 'Public' | 'Token' | 'Verified' | 'Student' | 'Owner' | 'Reviewer' | 'Admin' | 'Appeal' | 'Internal' | 'Hook';
// permissions: merged rows from the actor's custom (non-system) roles only; empty or absent for system-only actors.
export interface Actor { id: string; emailVerified: boolean; complete: boolean; suspended: boolean; hasProfile: boolean; roles: RoleCode[]; scopes: ModeratorScope[]; permissions?: RolePermission[];
  /** Signed in with the student's other address: the session belongs to that address, everything else to this account. */
  linked?: boolean }
let jwks: { url: string; resolver: JWTVerifyGetKey } | undefined;
export async function loadActor(tx: Querier, sub: string, sessionId?: string, requireAzure = false): Promise<Actor> {
  const { rows } = await tx.query(`SELECT u.id, u.email_confirmed_at IS NOT NULL AS verified,
    CASE WHEN p.id IS NULL AND u.email_confirmed_at IS NOT NULL THEN app_private.student_account(u.email) END AS account,
    a.policy_error AS azure_policy_error, a.present AS has_azure_identity,
    p.id IS NOT NULL AS has_profile, p.programme_id IS NOT NULL AND p.admission_year IS NOT NULL AS complete,
    p.suspended_at IS NOT NULL AS suspended,
    ARRAY(SELECT role_code FROM public.user_roles WHERE user_id=u.id ORDER BY role_code) AS roles,
    coalesce((SELECT jsonb_agg(jsonb_build_object('programme_id',s.programme_id,'programme_name',g.name,'admission_year',s.admission_year,'assigned_at',s.assigned_at) ORDER BY s.programme_id,s.admission_year)
      FROM public.moderator_scopes s JOIN public.programmes g ON g.id=s.programme_id WHERE s.user_id=u.id),'[]'::jsonb) AS scopes,
    coalesce((SELECT jsonb_agg(jsonb_build_object('module',rp.module,'can_view',rp.can_view,'can_edit',rp.can_edit,'can_remove',rp.can_remove) ORDER BY rp.module)
      FROM public.user_roles ur JOIN public.roles ro ON ro.code=ur.role_code AND NOT ro.is_system
      JOIN public.role_permissions rp ON rp.role_code=ur.role_code WHERE ur.user_id=u.id),'[]'::jsonb) AS permissions
    FROM app_private.auth_user($1) u LEFT JOIN public.profiles p ON p.id=u.id
    LEFT JOIN LATERAL (SELECT true AS present, policy_error FROM app_private.azure_account(u.id)) a ON true
    WHERE $2::uuid IS NULL OR app_private.auth_session_active(u.id, $2)`, [sub, sessionId ?? null]);
  const row = rows[0];
  if (!row) throw new AppError(401, 'unauthorized');
  if (requireAzure && !row.has_azure_identity) throw new AzurePolicyError('azure_identity_required');
  if (row.azure_policy_error) throw new AzurePolicyError(row.azure_policy_error);
  if (row.account) return { ...await loadActor(tx, row.account), linked: true };
  return { id: row.id, emailVerified: row.verified, complete: row.complete, suspended: row.suspended, hasProfile: row.has_profile, roles: row.roles, scopes: row.scopes, permissions: row.permissions ?? [] };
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
/** One browser at a time: ends the student's sessions that are older than the one in this new token. */
export async function endOtherSessions(db: Querier, token: string): Promise<void> {
  await db.query('SELECT app_private.end_other_sessions($1)', [z.uuid().parse(decodeJwt(token).session_id)]);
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
  // Coarse gate. Custom roles pass with any admin-module or review permission; customRoleCheck then narrows the
  // request to one module and action. Database helpers repeat the module check with app_private.has_permission.
  if (guard === 'Admin' && !actor.roles.includes('administrator') && !customAccess(actor, adminModules)) throw new AppError(403, 'forbidden');
  if (guard === 'Reviewer' && !actor.roles.includes('administrator') && !(actor.roles.includes('moderator') && actor.scopes.length)
    && !customAccess(actor, adminModules) && !customAccess(actor, ['review'])) throw new AppError(403, 'forbidden');
}
const adminModules: RoleModule[] = ['catalogue', 'users', 'settings'];
function customAccess(actor: Actor, modules: RoleModule[]): boolean {
  return (actor.permissions ?? []).some(p => modules.includes(p.module) && (p.can_view || p.can_edit || p.can_remove));
}
export type RoleAction = 'view' | 'edit' | 'remove';
export type ModuleFlags = { view: boolean; edit: boolean; remove: boolean };
export interface EffectivePermissions { is_admin: boolean; is_moderator: boolean; has_custom_role: boolean; modules: Record<RoleModule, ModuleFlags> }
const roleModules: RoleModule[] = ['browse', 'upload', 'review', 'catalogue', 'users', 'settings'];
const systemRoles = ['student', 'moderator', 'administrator'];
export function hasCustomRole(actor: Actor): boolean { return actor.roles.some(r => !systemRoles.includes(r)); }
/** True when the actor moderates through scopes: built-in moderator, or a custom role with review access. */
export function reviewsByScope(actor: Actor): boolean {
  return actor.roles.includes('moderator') || (actor.permissions ?? []).some(p => p.module === 'review' && (p.can_view || p.can_edit));
}
/**
 * Effective flags per module. Built-in administrators get everything. Browse and upload stay fully open for
 * plain students and built-in moderators; once a student holds any custom role, those two modules come only
 * from the OR of the custom roles. Staff modules always come from custom roles, plus review for scoped moderators.
 */
export function effectivePermissions(actor: Actor): EffectivePermissions {
  const isAdmin = actor.roles.includes('administrator'), isModerator = actor.roles.includes('moderator'), custom = hasCustomRole(actor);
  const all: ModuleFlags = { view: true, edit: true, remove: true };
  const merged = Object.fromEntries(roleModules.map(m => [m, { view: false, edit: false, remove: false }])) as Record<RoleModule, ModuleFlags>;
  for (const p of actor.permissions ?? []) {
    const f = merged[p.module]; if (!f) continue;
    f.view ||= p.can_view; f.edit ||= p.can_edit; f.remove ||= p.can_remove;
  }
  const modules = Object.fromEntries(roleModules.map(m => [m, isAdmin ? { ...all } : { ...merged[m] }])) as Record<RoleModule, ModuleFlags>;
  if (!isAdmin) {
    if (isModerator || !custom) { modules.browse = { ...all }; modules.upload = { ...all }; }
    if (isModerator && actor.scopes.length) modules.review = { ...modules.review, view: true, edit: true };
  }
  return { is_admin: isAdmin, is_moderator: isModerator, has_custom_role: custom, modules };
}
const adminPathModules: Record<string, RoleModule> = {
  campuses: 'catalogue', schools: 'catalogue', programmes: 'catalogue', courses: 'catalogue', instructors: 'catalogue',
  'resource-types': 'catalogue', tags: 'catalogue', domains: 'catalogue', terms: 'catalogue', offerings: 'catalogue',
  'no-result-queries': 'catalogue',
  users: 'users', roles: 'users', 'support-requests': 'users', 'suspension-requests': 'users',
  settings: 'settings', 'audit-logs': 'settings', stats: 'settings',
  moderation: 'review', resources: 'review',
};
// Student-facing operations narrowed for custom-role holders. Unlisted ones (profile, notifications, settings,
// auth, catalogue reference lists, dashboard stats, permissions) stay open to every student.
const studentOperationModules: Record<string, RoleModule> = {
  search: 'browse', suggestions: 'browse', getResource: 'browse', relatedResources: 'browse', downloadURL: 'browse',
  listBookmarks: 'browse', addBookmark: 'browse', removeBookmark: 'browse', addHelpful: 'browse', removeHelpful: 'browse',
  reportResource: 'browse', listFollows: 'browse', follow: 'browse', unfollow: 'browse', getCourse: 'browse',
  getPublicProfile: 'browse', listUserResources: 'browse',
  createDraft: 'upload', manageContribution: 'upload', updateDraft: 'upload', deleteDraft: 'upload', editMetadata: 'upload',
  createRevision: 'upload', uploadURL: 'upload', completeUpload: 'upload', removeDraftFile: 'upload', submitResource: 'upload',
  listMyResources: 'upload', getQuota: 'upload', createCatalogueRequest: 'upload', listMyCatalogueRequests: 'upload',
};
// Reading a signed download URL is a view even though the call is a POST.
const viewOperations = new Set(['downloadURL']);
/** Maps a guarded request to a permission module and action. null: always allowed, or an unmapped admin path. */
export function requestPermission(guard: Guard, method: string, pathname: string, operationId?: string): { module: RoleModule; action: RoleAction } | null {
  const action: RoleAction = method === 'GET' || method === 'HEAD' || (operationId && viewOperations.has(operationId)) ? 'view' : method === 'DELETE' ? 'remove' : 'edit';
  if (guard === 'Reviewer') return { module: 'review', action };
  if (guard === 'Admin') {
    const segment = /^\/api\/v1\/admin\/([^/]+)/.exec(pathname)?.[1];
    const mapped = segment ? adminPathModules[segment] : undefined;
    return mapped ? { module: mapped, action } : null;
  }
  const mapped = operationId ? studentOperationModules[operationId] : undefined;
  return mapped ? { module: mapped, action } : null;
}
/**
 * Central module check. Runs in apiRoute after authorize(). Built-in administrators, plain students and
 * built-in moderators (on review routes, with scopes) keep their unchanged behaviour. Custom-role holders are
 * held to their effective permissions on staff routes and on browse and upload routes. Role definitions and
 * role grants stay with built-in administrators, so a custom role cannot raise itself.
 */
export function customRoleCheck(actor: Actor | undefined, guard: Guard, method: string, pathname: string, operationId?: string): void {
  if (!actor || actor.roles.includes('administrator')) return;
  const staff = guard === 'Admin' || guard === 'Reviewer';
  if (!staff && !hasCustomRole(actor)) return;
  const target = requestPermission(guard, method, pathname, operationId);
  if (!target) { if (staff) throw new AppError(403, 'forbidden'); return; }
  if (target.module === 'review' && actor.roles.includes('moderator') && actor.scopes.length) return;
  if (staff && target.action !== 'view' && /^\/api\/v1\/admin\/(roles(\/|$)|users\/[^/]+\/roles(\/|$))/.test(pathname)) throw new AppError(403, 'forbidden');
  if (!effectivePermissions(actor).modules[target.module][target.action]) throw new AppError(403, 'forbidden');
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
