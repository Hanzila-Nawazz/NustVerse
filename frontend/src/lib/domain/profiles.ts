import 'server-only';
import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import type { RequestContext } from '../http';
import type { OperationInput } from '../validation';
import { effectivePermissions, type Actor } from '../auth';
import type { MyProfile, PublicProfile, AvatarUploadTarget } from '../contracts';
import { AppError } from '../errors';
import { assertStudentSchool, studentSchool } from '../student-email';
import { settingDefaults } from '../settings';
import * as storage from '../minio';
import { actorTx, omitNulls } from './context';

export const AVATAR_MAX_BYTES = 2097152;
export const avatarTypes = ['image/jpeg', 'image/png', 'image/webp'] as const;
type AvatarRow = { avatar_object_key?: string | null; avatar_content_type?: string | null };
// Magic bytes only; SVG, text, PDF and every other format are rejected.
export function detectAvatarType(bytes: Uint8Array): storage.AvatarContentType | null {
  const b = Buffer.from(bytes);
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length >= 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (b.length >= 12 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}
// Only <profile id>/<uuid> keys issued to this account are accepted.
export function assertOwnAvatarKey(key: string, actorId: string): void {
  const [owner, object, extra] = key.split('/');
  if (extra !== undefined || !object || owner !== actorId) throw new AppError(403, 'forbidden');
}
// Replace private storage columns with a short-lived signed URL, or null.
export async function withAvatarURL<T extends object>(ctx: RequestContext, row: T & AvatarRow): Promise<Omit<T, keyof AvatarRow> & { avatar_url: string | null }> {
  const { avatar_object_key: key, avatar_content_type: type, ...rest } = row;
  let url: string | null = null;
  if (key && type && (avatarTypes as readonly string[]).includes(type)) {
    const seconds = Math.min((ctx.settings ?? settingDefaults)['downloads.url_seconds'], 300);
    // A signing failure must not hide the rest of the profile.
    url = await storage.signAvatarGet({ key, contentType: type as storage.AvatarContentType, expiresAt: new Date(Date.now() + seconds * 1000) }).catch(() => null);
  }
  return { ...rest, avatar_url: url };
}
async function ownProfile(tx: PoolClient, actor: Actor): Promise<Omit<MyProfile, 'avatar_url'> & AvatarRow> {
  const { rows } = await tx.query(`SELECT u.id,u.email,coalesce(p.display_name,'') AS display_name,
    p.programme_id,p.admission_year,p.section,p.residence,coalesce(p.show_section,false) AS show_section,
    coalesce(p.show_residence,false) AS show_residence,coalesce(p.batch_self_changes,0) AS batch_self_changes,
    p.suspended_at,p.suspension_reason,p.created_at,p.updated_at,p.avatar_object_key,p.avatar_content_type,
    g.name AS programme_name,s.id AS school_id,s.name AS school_name,s.abbreviation AS school_abbreviation,
    c.id AS campus_id,c.code AS campus_code,c.name AS campus_name,d.year_tag,
    (SELECT e.school_id FROM public.allowed_email_domains e
      WHERE e.domain=lower(split_part(u.email,'@',2)) AND u.email_confirmed_at IS NOT NULL) AS locked_school_id,
    ARRAY(SELECT DISTINCT o.school_id FROM public.school_change_overrides o WHERE o.user_id=u.id
      AND o.email_domain=lower(split_part(u.email,'@',2)) AND u.email_confirmed_at IS NOT NULL) AS approved_school_ids
    FROM app_private.auth_user($1) u LEFT JOIN public.profiles p ON p.id=u.id
    LEFT JOIN public.programmes g ON g.id=p.programme_id LEFT JOIN public.schools s ON s.id=g.school_id
    LEFT JOIN public.campuses c ON c.id=s.campus_id LEFT JOIN public.profile_directory d ON d.id=u.id`, [actor.id]);
  if (!rows[0]) throw new AppError(401, 'unauthorized');
  const locked_school_id = rows[0].locked_school_id ?? (actor.emailVerified ? await studentSchool(tx, rows[0].email) : null);
  return omitNulls({ ...rows[0], locked_school_id, id: actor.id, email_verified: actor.emailVerified, has_profile: actor.hasProfile, is_profile_complete: actor.complete, is_suspended: actor.suspended, roles: actor.roles, moderator_scopes: actor.scopes });
}
const profileFor = (ctx: RequestContext) => async (tx: PoolClient, actor: Actor): Promise<MyProfile> => withAvatarURL(ctx, await ownProfile(tx, actor));
export const operations = {
  // Effective module flags for client navigation; the API enforces the same rules in customRoleCheck.
  async getMyPermissions(ctx: RequestContext) { return actorTx(ctx, 'Verified', true, async (_tx, actor) => effectivePermissions(actor)); },
  async getMyProfile(ctx: RequestContext) { return actorTx(ctx, 'Token', true, profileFor(ctx)); },
  async upsertMyProfile(ctx: RequestContext, input: OperationInput<'upsertMyProfile'>) {
    const result = await actorTx(ctx, 'Verified', false, async (tx, actor) => {
      const body = input.body;
      const old = (await tx.query('SELECT programme_id,admission_year FROM public.profiles WHERE id=$1', [actor.id])).rows[0];
      const programme = body.programme_id ?? old?.programme_id;
      const admissionYear = body.admission_year ?? old?.admission_year;
      if (!programme || !admissionYear) throw new AppError(422, 'validation_error');
      if (old?.admission_year && body.admission_year !== undefined && old.admission_year !== body.admission_year) throw new AppError(409, 'batch_change_requires_dedicated_endpoint');
      const hierarchy = await tx.query(`SELECT g.id,g.school_id,(SELECT u.email FROM app_private.auth_user($2) u WHERE u.email_confirmed_at IS NOT NULL) AS email FROM public.programmes g JOIN public.schools s ON s.id=g.school_id JOIN public.campuses c ON c.id=s.campus_id
        WHERE g.id=$1 AND g.is_active AND s.is_active AND c.is_active FOR SHARE OF g,s,c`, [programme, actor.id]);
      if (!hierarchy.rows.length) throw new AppError(422, 'inactive_programme');
      await tx.query('SELECT app_private.assert_profile_school($1,$2)', [actor.id, programme]);
      await assertStudentSchool(tx, actor.id, hierarchy.rows[0].email, hierarchy.rows[0].school_id);
      await tx.query(`INSERT INTO public.profiles(id,display_name,programme_id,admission_year,section,residence,show_section,show_residence)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT(id) DO UPDATE SET display_name=EXCLUDED.display_name,
        programme_id=EXCLUDED.programme_id,admission_year=EXCLUDED.admission_year,
        section=CASE WHEN $9 THEN EXCLUDED.section ELSE profiles.section END,
        residence=CASE WHEN $10 THEN EXCLUDED.residence ELSE profiles.residence END,
        show_section=EXCLUDED.show_section,show_residence=EXCLUDED.show_residence`, [actor.id, body.display_name, programme, admissionYear, body.section ?? null, body.residence ?? null, body.show_section, body.show_residence, Object.hasOwn(body, 'section'), Object.hasOwn(body, 'residence')]);
      const { loadActor } = await import('../auth');
      return profileFor(ctx)(tx, await loadActor(tx, actor.id));
    }, true);
    await ctx.deps.invalidateActor(ctx.actor!.id);
    return result;
  },
  async changeOwnBatch(ctx: RequestContext, input: OperationInput<'changeOwnBatch'>) {
    const result = await actorTx(ctx, 'Student', false, async (tx, actor) => {
      await tx.query('SELECT app_private.change_own_batch($1,$2::smallint)', [actor.id, input.body.admission_year]);
      return profileFor(ctx)(tx, actor);
    });
    await ctx.deps.invalidateActor(ctx.actor!.id);
    return result;
  },
  async getPublicProfile(ctx: RequestContext, input: OperationInput<'getPublicProfile'>): Promise<PublicProfile> {
    return actorTx(ctx, 'Student', true, async tx => {
      const { rows } = await tx.query(`SELECT d.id,d.display_name,d.campus_id,c.code AS campus_code,d.school_id,s.abbreviation AS school_abbreviation,
        d.programme_id,g.name AS programme_name,d.admission_year,d.year_tag,d.section,d.residence,p.avatar_object_key,p.avatar_content_type,
        (SELECT count(*)::integer FROM public.resources r WHERE r.uploader_id=d.id AND r.status='published') AS published_resource_count,
        (SELECT count(*)::integer FROM public.helpful_votes v JOIN public.resources r ON r.id=v.resource_id WHERE r.uploader_id=d.id AND r.status='published') AS helpful_vote_total
        FROM public.profile_directory d JOIN public.profiles p ON p.id=d.id LEFT JOIN public.programmes g ON g.id=d.programme_id
        LEFT JOIN public.schools s ON s.id=d.school_id LEFT JOIN public.campuses c ON c.id=d.campus_id WHERE d.id=$1`, [input.params.id]);
      if (!rows[0]) throw new AppError(404, 'not_found');
      return withAvatarURL(ctx, omitNulls(rows[0])) as Promise<PublicProfile>;
    });
  },
  async createAvatarUploadURL(ctx: RequestContext, input: OperationInput<'createAvatarUploadURL'>): Promise<AvatarUploadTarget> {
    return actorTx(ctx, 'Verified', true, async (tx, actor) => {
      if (!(await tx.query('SELECT 1 FROM public.profiles WHERE id=$1', [actor.id])).rows.length) throw new AppError(403, 'profile_incomplete');
      const seconds = Math.min((ctx.settings ?? settingDefaults)['uploads.url_seconds'], 600);
      const key = `${actor.id}/${randomUUID()}`, expires = new Date(Date.now() + seconds * 1000);
      const upload = await storage.createUpload({ key, byteSize: input.body.byte_size, contentType: input.body.content_type, expiresAt: expires });
      return { upload_key: key, upload, expires_at: expires.toISOString() };
    });
  },
  async setAvatar(ctx: RequestContext, input: OperationInput<'setAvatar'>): Promise<MyProfile> {
    const source = input.body.upload_key;
    assertOwnAvatarKey(source, ctx.actor!.id);
    await actorTx(ctx, 'Verified', true, async (tx, actor) => {
      if (!(await tx.query('SELECT 1 FROM public.profiles WHERE id=$1', [actor.id])).rows.length) throw new AppError(403, 'profile_incomplete');
    });
    const c = ctx.deps.config();
    const head = await storage.statAvatarUpload(source);
    if (head.size < 1 || head.size > AVATAR_MAX_BYTES || !(avatarTypes as readonly string[]).includes(head.contentType)) throw new AppError(422, 'invalid_upload');
    const destination = `${ctx.actor!.id}/${randomUUID()}`;
    await storage.promoteAvatar(source, destination, head.etag);
    const discard = () => storage.deleteObject(c.STORAGE_AVATAR_BUCKET, destination).catch(() => {});
    let previous = null as string | null, profile: MyProfile;
    try {
      // Sniff the immutable avatar-bucket copy, not the quarantine source a live PUT URL could still replace.
      const type = detectAvatarType(await storage.readAvatarPrefix(destination, 16));
      if (!type || type !== head.contentType) throw new AppError(422, 'invalid_upload');
      profile = await actorTx(ctx, 'Verified', false, async (tx, actor) => {
        const row = (await tx.query('SELECT avatar_object_key FROM public.profiles WHERE id=$1', [actor.id])).rows[0];
        if (!row) throw new AppError(403, 'profile_incomplete');
        previous = row.avatar_object_key ?? null;
        await tx.query('UPDATE public.profiles SET avatar_object_key=$2,avatar_content_type=$3,avatar_updated_at=clock_timestamp() WHERE id=$1', [actor.id, destination, type]);
        return profileFor(ctx)(tx, actor);
      });
    } catch (error) { await discard(); throw error; }
    // Best effort after commit: a failed delete leaves only an unreferenced private object.
    await storage.deleteObject(c.STORAGE_QUARANTINE_BUCKET, source).catch(() => {});
    if (previous && previous !== destination) await storage.deleteObject(c.STORAGE_AVATAR_BUCKET, previous).catch(() => {});
    return profile;
  },
  async removeAvatar(ctx: RequestContext): Promise<MyProfile> {
    let previous = null as string | null;
    const profile = await actorTx(ctx, 'Verified', false, async (tx, actor) => {
      previous = (await tx.query('SELECT avatar_object_key FROM public.profiles WHERE id=$1', [actor.id])).rows[0]?.avatar_object_key ?? null;
      if (previous) await tx.query('UPDATE public.profiles SET avatar_object_key=NULL,avatar_content_type=NULL,avatar_updated_at=NULL WHERE id=$1', [actor.id]);
      return profileFor(ctx)(tx, actor);
    });
    if (previous) await storage.deleteObject(ctx.deps.config().STORAGE_AVATAR_BUCKET, previous).catch(() => {});
    return profile;
  },
};
