import 'server-only';
import type { PoolClient } from 'pg';
import type { RequestContext } from '../http';
import type { OperationInput } from '../validation';
import type { Actor } from '../auth';
import type { MyProfile, PublicProfile } from '../contracts';
import { AppError } from '../errors';
import { actorTx, omitNulls } from './context';
async function ownProfile(tx: PoolClient, actor: Actor): Promise<MyProfile> {
  const { rows } = await tx.query(`SELECT u.id,u.email,coalesce(p.display_name,'') AS display_name,
    p.programme_id,p.admission_year,p.section,p.residence,coalesce(p.show_section,false) AS show_section,
    coalesce(p.show_residence,false) AS show_residence,coalesce(p.batch_self_changes,0) AS batch_self_changes,
    p.suspended_at,p.suspension_reason,p.created_at,p.updated_at,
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
  return omitNulls({ ...rows[0], id: actor.id, email_verified: actor.emailVerified, has_profile: actor.hasProfile, is_profile_complete: actor.complete, is_suspended: actor.suspended, roles: actor.roles, moderator_scopes: actor.scopes }) as MyProfile;
}
export const operations = {
  async getMyProfile(ctx: RequestContext) { return actorTx(ctx, 'Token', true, ownProfile); },
  async upsertMyProfile(ctx: RequestContext, input: OperationInput<'upsertMyProfile'>) {
    const result = await actorTx(ctx, 'Verified', false, async (tx, actor) => {
      const body = input.body;
      const old = (await tx.query('SELECT programme_id,admission_year FROM public.profiles WHERE id=$1', [actor.id])).rows[0];
      const programme = body.programme_id ?? old?.programme_id;
      const admissionYear = body.admission_year ?? old?.admission_year;
      if (!programme || !admissionYear) throw new AppError(422, 'validation_error');
      if (old?.admission_year && body.admission_year !== undefined && old.admission_year !== body.admission_year) throw new AppError(409, 'batch_change_requires_dedicated_endpoint');
      const hierarchy = await tx.query(`SELECT g.id FROM public.programmes g JOIN public.schools s ON s.id=g.school_id JOIN public.campuses c ON c.id=s.campus_id
        WHERE g.id=$1 AND g.is_active AND s.is_active AND c.is_active FOR SHARE OF g,s,c`, [programme]);
      if (!hierarchy.rows.length) throw new AppError(422, 'inactive_programme');
      await tx.query('SELECT app_private.assert_profile_school($1,$2)', [actor.id, programme]);
      await tx.query(`INSERT INTO public.profiles(id,display_name,programme_id,admission_year,section,residence,show_section,show_residence)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT(id) DO UPDATE SET display_name=EXCLUDED.display_name,
        programme_id=EXCLUDED.programme_id,admission_year=EXCLUDED.admission_year,
        section=CASE WHEN $9 THEN EXCLUDED.section ELSE profiles.section END,
        residence=CASE WHEN $10 THEN EXCLUDED.residence ELSE profiles.residence END,
        show_section=EXCLUDED.show_section,show_residence=EXCLUDED.show_residence`, [actor.id, body.display_name, programme, admissionYear, body.section ?? null, body.residence ?? null, body.show_section, body.show_residence, Object.hasOwn(body, 'section'), Object.hasOwn(body, 'residence')]);
      const { loadActor } = await import('../auth');
      return ownProfile(tx, await loadActor(tx, actor.id));
    }, true);
    await ctx.deps.invalidateActor(ctx.actor!.id);
    return result;
  },
  async changeOwnBatch(ctx: RequestContext, input: OperationInput<'changeOwnBatch'>) {
    const result = await actorTx(ctx, 'Student', false, async (tx, actor) => {
      await tx.query('SELECT app_private.change_own_batch($1,$2::smallint)', [actor.id, input.body.admission_year]);
      return ownProfile(tx, actor);
    });
    await ctx.deps.invalidateActor(ctx.actor!.id);
    return result;
  },
  async getPublicProfile(ctx: RequestContext, input: OperationInput<'getPublicProfile'>): Promise<PublicProfile> {
    return actorTx(ctx, 'Student', true, async tx => {
      const { rows } = await tx.query(`SELECT d.id,d.display_name,d.campus_id,c.code AS campus_code,d.school_id,s.abbreviation AS school_abbreviation,
        d.programme_id,g.name AS programme_name,d.admission_year,d.year_tag,d.section,d.residence,
        (SELECT count(*)::integer FROM public.resources r WHERE r.uploader_id=d.id AND r.status='published') AS published_resource_count,
        (SELECT count(*)::integer FROM public.helpful_votes v JOIN public.resources r ON r.id=v.resource_id WHERE r.uploader_id=d.id AND r.status='published') AS helpful_vote_total
        FROM public.profile_directory d LEFT JOIN public.programmes g ON g.id=d.programme_id
        LEFT JOIN public.schools s ON s.id=d.school_id LEFT JOIN public.campuses c ON c.id=d.campus_id WHERE d.id=$1`, [input.params.id]);
      if (!rows[0]) throw new AppError(404, 'not_found');
      return omitNulls(rows[0]) as PublicProfile;
    });
  },
};
