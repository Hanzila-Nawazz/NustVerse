import 'server-only';
import { invalidateSettings } from '../settings';
import type { PoolClient } from 'pg';
import type { RequestContext } from '../http';
import type { OperationInput } from '../validation';
import { createHash } from 'node:crypto';
import { AppError } from '../errors';
import { actorTx,assertUnchanged,listRows,omitNulls,audit,auditFields } from './context';
import { queue } from './moderation';
import { purgeObjects,activeChoices } from './resources';
const catalogue = {
  Campus:{table:'campuses',fields:['code','name','city','location','is_active']},
  School:{table:'schools',fields:['campus_id','name','abbreviation','is_active']},
  Programme:{table:'programmes',fields:['school_id','name','duration_years','is_active']},
  Course:{table:'courses',fields:['school_id','code','title','is_active']},
  Instructor:{table:'instructors',fields:['name','description','is_active']},
  ResourceType:{table:'resource_types',fields:['name','description','is_active']},
  AllowedDomain:{table:'allowed_email_domains',fields:['domain','school_id','is_active']},
  Tag:{table:'tags',fields:['name','is_active']},
} as const;
async function writeCatalogue(ctx: RequestContext,kind: keyof typeof catalogue,body: Record<string,unknown>,id?: string){
  return actorTx(ctx,'Admin',false,async(tx,actor)=>{
    const cfg=catalogue[kind];const fields: string[]=cfg.fields.filter(k=>Object.hasOwn(body,k));const values=fields.map(k=>body[k]);
    if(kind==='AllowedDomain'&&body.clear_school){fields.push('school_id');values.push(null);}
    let row;
    if(id){
      if(!fields.length)throw new AppError(422,'validation_error');
      const current=(await tx.query(`SELECT * FROM public.${cfg.table} WHERE id=$1`,[id])).rows[0];
      if(!current)throw new AppError(404,'not_found');
      assertUnchanged(body.expected as Record<string,unknown>|undefined,current);
      row=(await tx.query(`UPDATE public.${cfg.table} SET ${fields.map((k,i)=>`${k}=$${i+2}`).join(',')} WHERE id=$1 RETURNING *`,[id,...values])).rows[0];
    }else{
      row=(await tx.query(`INSERT INTO public.${cfg.table}(${fields.join(',')}) VALUES(${fields.map((_,i)=>`$${i+1}`).join(',')}) RETURNING *`,values)).rows[0];
      if(kind==='Instructor'){
        const schoolIds=body.school_ids as string[];
        await tx.query('INSERT INTO public.instructor_schools(instructor_id,school_id) SELECT $1,unnest($2::uuid[])',[row.id,schoolIds]);row.school_ids=schoolIds;
      }
    }
    await audit(tx,actor.id,cfg.table,row.id,id?'updated':'created',body.reason as string);return omitNulls(row);
  }, kind === 'Programme' || kind === 'AllowedDomain');
}
const userFields = `p.id,u.email,u.email_confirmed_at IS NOT NULL AS email_verified,p.display_name,p.programme_id,g.name AS programme_name,p.admission_year,p.suspended_at IS NOT NULL AS is_suspended,p.suspended_at,p.suspension_reason,p.created_at,
 ARRAY(SELECT role_code FROM public.user_roles WHERE user_id=p.id ORDER BY role_code) AS roles,
 coalesce((SELECT jsonb_agg(jsonb_build_object('programme_id',s.programme_id,'programme_name',g.name,'admission_year',s.admission_year,'assigned_at',s.assigned_at) ORDER BY s.programme_id,s.admission_year) FROM public.moderator_scopes s JOIN public.programmes g ON g.id=s.programme_id WHERE s.user_id=p.id),'[]'::jsonb) AS moderator_scopes`;
const userFrom='FROM public.profiles p CROSS JOIN LATERAL app_private.auth_user(p.id) u LEFT JOIN public.programmes g ON g.id=p.programme_id';
async function user(tx: PoolClient,id: string){const row=(await tx.query(`SELECT ${userFields} ${userFrom} WHERE p.id=$1`,[id])).rows[0];if(!row)throw new AppError(404,'not_found');return omitNulls(row);}
async function protectAdmin(tx: PoolClient,id: string){
  const row=(await tx.query(`SELECT EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=$1 AND role_code='administrator') AND app_private.is_active_student($1) AS active`,[id])).rows[0];
  if(row.active&&!(await tx.query(`SELECT p.id FROM public.profiles p JOIN public.user_roles r ON r.user_id=p.id AND r.role_code='administrator' WHERE p.id<>$1 AND app_private.is_active_student(p.id) LIMIT 1`,[id])).rows.length)throw new AppError(409,'last_active_administrator');
}
/** Suspends an account and closes a waiting suspension request, so no one decides on it twice. */
export async function suspendAccount(tx: PoolClient,actorId: string,id: string,reason: string){
  await protectAdmin(tx,id);
  await tx.query('UPDATE public.profiles SET suspended_at=coalesce(suspended_at,now()),suspension_reason=$2 WHERE id=$1',[id,reason]);
  await tx.query("UPDATE public.suspension_requests SET status='approved',reviewed_by=$2,review_reason=$3,reviewed_at=now() WHERE user_id=$1 AND status='pending'",[id,actorId,reason]);
  await audit(tx,actorId,'user',id,'suspended',reason);
}
async function accountWrite<T>(ctx: RequestContext,id: string,fn:(tx:PoolClient,actorId:string)=>Promise<T>){
  const output=await actorTx(ctx,'Admin',false,async(tx,actor)=>{
    if(!(await tx.query('SELECT id FROM public.profiles WHERE id=$1 FOR UPDATE',[id])).rows.length)throw new AppError(404,'not_found');return fn(tx,actor.id);
  });
  // Authorization always reads the database. Cache invalidation failure cannot undo a committed action.
  await ctx.deps.invalidateActor(id).catch(()=>{});return output;
}
// Custom roles. Codes are slugs of the display name; system roles are read-only.
const roleFields=`r.code,r.name,nullif(r.description,'') AS description,r.is_system,r.created_at,r.updated_at,
 coalesce((SELECT jsonb_agg(jsonb_build_object('module',p.module,'can_view',p.can_view,'can_edit',p.can_edit,'can_remove',p.can_remove) ORDER BY array_position(ARRAY['browse','upload','review','catalogue','users','settings'],p.module)) FROM public.role_permissions p WHERE p.role_code=r.code),'[]'::jsonb) AS permissions,
 (SELECT count(*)::int FROM public.user_roles u WHERE u.role_code=r.code) AS user_count`;
export function roleSlug(name: string): string {
  const slug=name.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'');
  return (/^[0-9]/.test(slug)?`role-${slug}`:slug).slice(0,40).replace(/-+$/,'');
}
// audit_log.entity_id is a uuid; a role is identified by a stable name-based id plus details.role_code.
export function roleAuditId(code: string): string {
  const h=createHash('md5').update(`role:${code}`).digest('hex');
  return `${h.slice(0,8)}-${h.slice(8,12)}-${h.slice(12,16)}-${h.slice(16,20)}-${h.slice(20,32)}`;
}
async function roleRow(tx: PoolClient,code: string){const row=(await tx.query(`SELECT ${roleFields} FROM public.roles r WHERE r.code=$1`,[code])).rows[0];if(!row)throw new AppError(404,'not_found');return omitNulls(row);}
async function lockedRole(tx: PoolClient,code: string){
  const row=(await tx.query('SELECT is_system FROM public.roles WHERE code=$1 FOR UPDATE',[code])).rows[0];
  if(!row)throw new AppError(404,'not_found');if(row.is_system)throw new AppError(409,'role_locked');
}
type Grant={module:string;can_view:boolean;can_edit:boolean;can_remove:boolean};
/** One comparable line per area that allows something, in a fixed order. */
const grants=(permissions: Grant[])=>permissions.filter(p=>p.can_view||p.can_edit||p.can_remove).map(p=>[p.module,p.can_view,p.can_edit,p.can_remove].join(':')).sort();
async function setPermissions(tx: PoolClient,code: string,permissions: Grant[]){
  await tx.query('DELETE FROM public.role_permissions WHERE role_code=$1',[code]);
  await tx.query(`INSERT INTO public.role_permissions(role_code,module,can_view,can_edit,can_remove)
    SELECT $1,x.module,x.can_view,x.can_edit,x.can_remove FROM jsonb_to_recordset($2::jsonb) AS x(module text,can_view boolean,can_edit boolean,can_remove boolean)
    WHERE x.can_view OR x.can_edit OR x.can_remove`,[code,JSON.stringify(permissions)]);
}
/** Readable name of the audited row. Ids are unique across tables, so each lookup is tried in turn. */
const auditName=`coalesce((SELECT r.title FROM public.resources r WHERE r.id=a.entity_id),(SELECT concat_ws(' ',c.code,c.title) FROM public.courses c WHERE c.id=a.entity_id),
 (SELECT i.name FROM public.instructors i WHERE i.id=a.entity_id),(SELECT concat_ws(' ',t.season,t.year) FROM public.terms t WHERE t.id=a.entity_id),
 (SELECT t.name FROM public.resource_types t WHERE t.id=a.entity_id),(SELECT x.display_name FROM public.profiles x WHERE x.id=a.entity_id),
 (SELECT concat_ws(', ',q.proposed_name,x.display_name) FROM public.catalogue_requests q JOIN public.profiles x ON x.id=q.requester_id WHERE q.id=a.entity_id),
 (SELECT concat_ws(', ',initcap(replace(q.category,'_',' ')),x.display_name) FROM public.support_requests q JOIN public.profiles x ON x.id=q.user_id WHERE q.id=a.entity_id),
 (SELECT s.name FROM public.schools s WHERE s.id=a.entity_id),(SELECT g.name FROM public.programmes g WHERE g.id=a.entity_id),(SELECT c.name FROM public.campuses c WHERE c.id=a.entity_id),
 a.details->>'role_code',a.details->>'key')`;
const supportFields='q.id,q.user_id,q.category,q.requested_year,q.requested_school_id,q.reason,q.status,q.reviewed_by,q.review_reason,q.reviewed_at,q.created_at';
const noResultSql='SELECT query,count(*)::int AS hit_count,max(created_at) AS last_seen FROM public.search_no_results GROUP BY query ORDER BY hit_count DESC,last_seen DESC,query';
const settingFields = 'id,key,value_type,value,default_value,min_value::float8 AS min_value,max_value::float8 AS max_value,allowed_values,description,updated_by,updated_at';
async function offering(tx: PoolClient,id: string) {
  const { rows } = await tx.query(`SELECT o.id,o.course_id,c.code AS course_code,c.title AS course_title,o.term_id,
    t.season AS term_season,t.year AS term_year,o.instructor_id,i.name AS instructor_name,o.created_at
    FROM public.course_offerings o JOIN public.courses c ON c.id=o.course_id
    LEFT JOIN public.terms t ON t.id=o.term_id LEFT JOIN public.instructors i ON i.id=o.instructor_id WHERE o.id=$1`,[id]);
  return omitNulls(rows[0]);
}
export const operations = {
  async listSettings(ctx: RequestContext) {
    return actorTx(ctx,'Admin',true,async tx => ({items:omitNulls((await tx.query(
      `SELECT ${settingFields} FROM public.app_settings ORDER BY key`,
    )).rows)}));
  },
  async patchSetting(ctx: RequestContext,input: OperationInput<'patchSetting'>) {
    const { expected, value, reason } = input.body;
    const result = await actorTx(ctx,'Admin',false,async (tx,actor) => {
      const current = expected && (await tx.query('SELECT value FROM public.app_settings WHERE key=$1',[input.params.key])).rows[0];
      if (current) assertUnchanged(expected,current);
      return omitNulls((await tx.query(
        `SELECT ${settingFields} FROM app_private.patch_app_setting($1,$2,$3::jsonb,$4)`,
        [actor.id,input.params.key,JSON.stringify(value),reason],
      )).rows[0]);
    });
    if (ctx.deps.settings) await invalidateSettings();
    return result;
  },
  async updateTerm(ctx: RequestContext,input: OperationInput<'updateTerm'>) {
    return actorTx(ctx,'Admin',false,async (tx,actor) => {
      const current = input.body.expected && (await tx.query('SELECT season,year FROM public.terms WHERE id=$1',[input.params.id])).rows[0];
      if (current) assertUnchanged(input.body.expected,current);
      const { rows } = await tx.query(`UPDATE public.terms SET season=coalesce($2,season),year=coalesce($3,year)
        WHERE id=$1 RETURNING id,season,year,created_at`, [input.params.id,input.body.season ?? null,input.body.year ?? null]);
      if (!rows.length) throw new AppError(404,'not_found');
      await audit(tx,actor.id,'term',input.params.id,'updated',input.body.reason);
      return rows[0];
    },true);
  },
  async updateOffering(ctx: RequestContext,input: OperationInput<'updateOffering'>) {
    return actorTx(ctx,'Admin',false,async (tx,actor) => {
      const id = input.params.id, body = input.body;
      await tx.query('SELECT id FROM public.resources WHERE offering_id=$1 ORDER BY id FOR UPDATE',[id]);
      const current = body.expected && (await tx.query('SELECT term_id,instructor_id FROM public.course_offerings WHERE id=$1',[id])).rows[0];
      if (current) assertUnchanged(body.expected,current);
      const { rowCount } = await tx.query(`UPDATE public.course_offerings SET
        term_id=CASE WHEN $2 THEN $3 ELSE term_id END,
        instructor_id=CASE WHEN $4 THEN $5 ELSE instructor_id END WHERE id=$1`,
      [id,body.term_id !== undefined,body.term_id ?? null,body.instructor_id !== undefined,body.instructor_id ?? null]);
      if (!rowCount) throw new AppError(404,'not_found');
      await activeChoices(tx,id);
      await audit(tx,actor.id,'course_offering',id,'updated',body.reason);
      return offering(tx,id);
    },true);
  },
  async createAdminCampus(ctx: RequestContext,input: OperationInput<'createAdminCampus'>){return writeCatalogue(ctx,'Campus',input.body);},
  async updateAdminCampus(ctx: RequestContext,input: OperationInput<'updateAdminCampus'>){return writeCatalogue(ctx,'Campus',input.body,input.params.id);},
  async createAdminSchool(ctx: RequestContext,input: OperationInput<'createAdminSchool'>){return writeCatalogue(ctx,'School',input.body);},
  async updateAdminSchool(ctx: RequestContext,input: OperationInput<'updateAdminSchool'>){return writeCatalogue(ctx,'School',input.body,input.params.id);},
  async createAdminProgramme(ctx: RequestContext,input: OperationInput<'createAdminProgramme'>){return writeCatalogue(ctx,'Programme',input.body);},
  async updateAdminProgramme(ctx: RequestContext,input: OperationInput<'updateAdminProgramme'>){return writeCatalogue(ctx,'Programme',input.body,input.params.id);},
  async createAdminCourse(ctx: RequestContext,input: OperationInput<'createAdminCourse'>){return writeCatalogue(ctx,'Course',input.body);},
  async updateAdminCourse(ctx: RequestContext,input: OperationInput<'updateAdminCourse'>){return writeCatalogue(ctx,'Course',input.body,input.params.id);},
  async createAdminInstructor(ctx: RequestContext,input: OperationInput<'createAdminInstructor'>){return writeCatalogue(ctx,'Instructor',input.body);},
  async updateAdminInstructor(ctx: RequestContext,input: OperationInput<'updateAdminInstructor'>){return writeCatalogue(ctx,'Instructor',input.body,input.params.id);},
  async createAdminResourceType(ctx: RequestContext,input: OperationInput<'createAdminResourceType'>){return writeCatalogue(ctx,'ResourceType',input.body);},
  async updateAdminResourceType(ctx: RequestContext,input: OperationInput<'updateAdminResourceType'>){return writeCatalogue(ctx,'ResourceType',input.body,input.params.id);},
  async createAdminAllowedDomain(ctx: RequestContext,input: OperationInput<'createAdminAllowedDomain'>){return writeCatalogue(ctx,'AllowedDomain',input.body);},
  async updateAdminAllowedDomain(ctx: RequestContext,input: OperationInput<'updateAdminAllowedDomain'>){return writeCatalogue(ctx,'AllowedDomain',input.body,input.params.id);},
  async createAdminTag(ctx: RequestContext,input: OperationInput<'createAdminTag'>){return writeCatalogue(ctx,'Tag',input.body);},
  async updateAdminTag(ctx: RequestContext,input: OperationInput<'updateAdminTag'>){return writeCatalogue(ctx,'Tag',input.body,input.params.id);},
  async adminDomains(ctx: RequestContext,input: OperationInput<'adminDomains'>){return actorTx(ctx,'Admin',true,tx=>listRows(tx,'SELECT id,domain,school_id,is_active,created_at FROM public.allowed_email_domains ORDER BY domain,id',[],input.query));},
  async createTerm(ctx: RequestContext,input: OperationInput<'createTerm'>){return actorTx(ctx,'Admin',false,async(tx,actor)=>{const b=input.body,row=(await tx.query('INSERT INTO public.terms(season,year) VALUES($1,$2) RETURNING id,season,year,created_at',[b.season,b.year])).rows[0];await audit(tx,actor.id,'term',row.id,'created',b.reason);return row;});},
  async createOffering(ctx: RequestContext,input: OperationInput<'createOffering'>){return actorTx(ctx,'Admin',false,async(tx,actor)=>{
    const b=input.body,row=(await tx.query('INSERT INTO public.course_offerings(course_id,term_id,instructor_id) VALUES($1,$2,$3) RETURNING id',[b.course_id,b.term_id??null,b.instructor_id??null])).rows[0];await activeChoices(tx,row.id);
    await audit(tx,actor.id,'course_offering',row.id,'created',b.reason);
    return offering(tx,row.id);
  });},
  async mergeOfferings(ctx: RequestContext,input: OperationInput<'mergeOfferings'>){return actorTx(ctx,'Admin',false,async(tx,actor)=>{
    const b=input.body;
    // Resource-before-offering ordering matches submit and metadata workflows.
    await tx.query('SELECT id FROM public.resources WHERE offering_id=ANY($1::uuid[]) ORDER BY id FOR UPDATE',[[b.source_offering_id,b.target_offering_id]]);
    const rows=(await tx.query('SELECT id,course_id FROM public.course_offerings WHERE id=ANY($1::uuid[]) ORDER BY id FOR UPDATE',[[b.source_offering_id,b.target_offering_id]])).rows;
    if(rows.length!==2)throw new AppError(404,'not_found');if(rows[0].course_id!==rows[1].course_id)throw new AppError(422,'validation_error');
    const changed=await tx.query('UPDATE public.resources SET offering_id=$2 WHERE offering_id=$1',[b.source_offering_id,b.target_offering_id]);
    await tx.query('DELETE FROM public.course_offerings WHERE id=$1',[b.source_offering_id]);await audit(tx,actor.id,'course_offering',b.source_offering_id,'merged',b.reason,{source_offering_id:b.source_offering_id,target_offering_id:b.target_offering_id});return {reassigned_resources:changed.rowCount??0};
  });},
  async linkCoursesProgrammes(ctx: RequestContext,input: OperationInput<'linkCoursesProgrammes'>){return actorTx(ctx,'Admin',false,async(tx,actor)=>{
    // Programme-course membership is explicitly many-to-many, including shared courses across schools.
    const b=input.body;if(!(await tx.query('SELECT c.id FROM public.courses c CROSS JOIN public.programmes p WHERE c.id=$1 AND p.id=$2 FOR SHARE OF c,p',[input.params.id,b.programme_id])).rows.length)throw new AppError(422,'invalid_catalogue_choice');
    const r=await tx.query('INSERT INTO public.programme_courses(course_id,programme_id) VALUES($1,$2) ON CONFLICT DO NOTHING',[input.params.id,b.programme_id]);if(r.rowCount)await audit(tx,actor.id,'course',input.params.id,'programme_linked',b.reason);
  });},
  async unlinkCoursesProgrammes(ctx: RequestContext,input: OperationInput<'unlinkCoursesProgrammes'>){return actorTx(ctx,'Admin',false,async(tx,actor)=>{const r=await tx.query('DELETE FROM public.programme_courses WHERE course_id=$1 AND programme_id=$2',[input.params.id,input.params.programmeId]);if(r.rowCount)await audit(tx,actor.id,'course',input.params.id,'programme_unlinked',input.body.reason);});},
  async linkCoursesAliases(ctx: RequestContext,input: OperationInput<'linkCoursesAliases'>){return actorTx(ctx,'Admin',false,async(tx,actor)=>{
    const r=await tx.query('INSERT INTO public.course_aliases(course_id,alias) VALUES($1,$2) ON CONFLICT DO NOTHING RETURNING id,course_id,alias,created_at',[input.params.id,input.body.alias]);
    if(r.rows.length){await audit(tx,actor.id,'course',input.params.id,'alias_added',input.body.reason);return r.rows[0];}
    return (await tx.query('SELECT id,course_id,alias,created_at FROM public.course_aliases WHERE course_id=$1 AND lower(alias)=lower($2)',[input.params.id,input.body.alias])).rows[0];
  });},
  async unlinkCoursesAliases(ctx: RequestContext,input: OperationInput<'unlinkCoursesAliases'>){return actorTx(ctx,'Admin',false,async(tx,actor)=>{const r=await tx.query('DELETE FROM public.course_aliases WHERE course_id=$1 AND id=$2',[input.params.id,input.params.aliasId]);if(r.rowCount)await audit(tx,actor.id,'course',input.params.id,'alias_removed',input.body.reason);});},
  async linkInstructorsSchools(ctx: RequestContext,input: OperationInput<'linkInstructorsSchools'>){return actorTx(ctx,'Admin',false,async(tx,actor)=>{const r=await tx.query('INSERT INTO public.instructor_schools(instructor_id,school_id) VALUES($1,$2) ON CONFLICT DO NOTHING',[input.params.id,input.body.school_id]);if(r.rowCount)await audit(tx,actor.id,'instructor',input.params.id,'school_linked',input.body.reason);});},
  async unlinkInstructorsSchools(ctx: RequestContext,input: OperationInput<'unlinkInstructorsSchools'>){return actorTx(ctx,'Admin',false,async(tx,actor)=>{const r=await tx.query('DELETE FROM public.instructor_schools WHERE instructor_id=$1 AND school_id=$2',[input.params.id,input.params.schoolId]);if(r.rowCount)await audit(tx,actor.id,'instructor',input.params.id,'school_unlinked',input.body.reason);});},
  async adminUsers(ctx: RequestContext,input: OperationInput<'adminUsers'>){return actorTx(ctx,'Admin',true,tx=>{const q=input.query;return listRows(tx,`SELECT ${userFields} ${userFrom} WHERE ($1::text IS NULL OR p.display_name ILIKE $1 OR u.email ILIKE $1) AND ($2::text IS NULL OR EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=p.id AND role_code=$2)) AND ($3::boolean IS NULL OR (p.suspended_at IS NOT NULL)=$3) AND ($4::uuid IS NULL OR p.programme_id=$4) ORDER BY p.created_at DESC,p.id`,[q.q?`%${q.q.replace(/[\\%_]/g,'\\$&')}%`:null,q.role??null,q.is_suspended??null,q.programme_id??null],q);});},
  async grantRole(ctx: RequestContext,input: OperationInput<'grantRole'>){return accountWrite(ctx,input.params.id,async(tx,actorId)=>{const b=input.body;const r=await tx.query('INSERT INTO public.user_roles(user_id,role_code,granted_by) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',[input.params.id,b.role_code,actorId]);if(r.rowCount)await audit(tx,actorId,'user',input.params.id,'role_granted',b.reason,{role_code:b.role_code});return user(tx,input.params.id);});},
  async revokeRole(ctx: RequestContext,input: OperationInput<'revokeRole'>){return accountWrite(ctx,input.params.id,async(tx,actorId)=>{if(input.params.role==='administrator')await protectAdmin(tx,input.params.id);const r=await tx.query('DELETE FROM public.user_roles WHERE user_id=$1 AND role_code=$2',[input.params.id,input.params.role]);if(r.rowCount)await audit(tx,actorId,'user',input.params.id,'role_revoked',input.body.reason,{role_code:input.params.role});});},
  async replaceScopes(ctx: RequestContext,input: OperationInput<'replaceScopes'>){return accountWrite(ctx,input.params.id,async(tx,actorId)=>{
    // Scopes belong to the built-in moderator role, or else to a held custom role with review access.
    const holder=(await tx.query(`SELECT r.role_code FROM public.user_roles r WHERE r.user_id=$1 AND (r.role_code='moderator' OR EXISTS(SELECT 1 FROM public.roles c JOIN public.role_permissions p ON p.role_code=c.code WHERE c.code=r.role_code AND NOT c.is_system AND p.module='review' AND (p.can_view OR p.can_edit))) ORDER BY r.role_code<>'moderator',r.role_code LIMIT 1`,[input.params.id])).rows[0];
    if(!holder)throw new AppError(409,'invalid_state');
    if(input.body.expected){
      const list=(scopes: {programme_id:string;admission_year:number}[])=>scopes.map(s=>`${s.programme_id}:${s.admission_year}`).sort();
      const current=(await tx.query('SELECT programme_id,admission_year FROM public.moderator_scopes WHERE user_id=$1',[input.params.id])).rows;
      assertUnchanged({scopes:list(input.body.expected.scopes)},{scopes:list(current)});
    }
    const scopes=input.body.scopes,ids=[...new Set(scopes.map(s=>s.programme_id))];
    if((await tx.query('SELECT id FROM public.programmes WHERE id=ANY($1::uuid[]) AND is_active FOR SHARE',[ids])).rows.length!==ids.length)throw new AppError(422,'invalid_catalogue_choice');
    await tx.query('DELETE FROM public.moderator_scopes WHERE user_id=$1',[input.params.id]);
    for(const s of scopes)await tx.query('INSERT INTO public.moderator_scopes(user_id,role_code,programme_id,admission_year,assigned_by) VALUES($1,$2,$3,$4,$5)',[input.params.id,holder.role_code,s.programme_id,s.admission_year,actorId]);
    await audit(tx,actorId,'user',input.params.id,'scopes_replaced',input.body.reason);return user(tx,input.params.id);
  });},
  async suspendUser(ctx: RequestContext,input: OperationInput<'suspendUser'>){return accountWrite(ctx,input.params.id,async(tx,actorId)=>{await suspendAccount(tx,actorId,input.params.id,input.body.reason);return user(tx,input.params.id);});},
  async unsuspendUser(ctx: RequestContext,input: OperationInput<'unsuspendUser'>){return accountWrite(ctx,input.params.id,async(tx,actorId)=>{await tx.query('UPDATE public.profiles SET suspended_at=NULL,suspension_reason=NULL WHERE id=$1',[input.params.id]);await audit(tx,actorId,'user',input.params.id,'unsuspended',input.body.reason);return user(tx,input.params.id);});},
  async adminSupport(ctx: RequestContext,input: OperationInput<'adminSupport'>){return actorTx(ctx,'Admin',true,tx=>listRows(tx,`SELECT ${supportFields},p.display_name AS requester_name,u.email AS requester_email,v.display_name AS reviewer_name FROM public.support_requests q JOIN public.profiles p ON p.id=q.user_id LEFT JOIN public.profiles v ON v.id=q.reviewed_by CROSS JOIN LATERAL app_private.auth_user(q.user_id) u WHERE ($1::text IS NULL OR q.status=$1) AND ($2::text IS NULL OR q.category=$2) ORDER BY q.status<>'pending',CASE WHEN q.status='pending' THEN q.created_at END,q.reviewed_at DESC,q.id`,[input.query.status??null,input.query.category??null],input.query));},
  async reviewSupport(ctx: RequestContext,input: OperationInput<'reviewSupport'>){
    let affected: string | undefined;
    const result=await actorTx(ctx,'Admin',false,async(tx,actor)=>{
      const request=(await tx.query('SELECT user_id FROM public.support_requests WHERE id=$1',[input.params.id])).rows[0];if(!request)throw new AppError(404,'not_found');
      affected=request.user_id;
      await tx.query('SELECT app_private.review_support_request($1,$2,$3,$4)',[actor.id,input.params.id,input.body.approve,input.body.reason]);
      return omitNulls((await tx.query(`SELECT ${supportFields} FROM public.support_requests q WHERE q.id=$1`,[input.params.id])).rows[0]);
    }, true);
    if(affected)await ctx.deps.invalidateActor(affected).catch(()=>{});return result;
  },
  async escalated(ctx: RequestContext,input: OperationInput<'escalated'>){return actorTx(ctx,'Admin',true,(tx,actor)=>queue(tx,actor,input.query,true));},
  async hiddenResources(ctx: RequestContext,input: OperationInput<'hiddenResources'>){return actorTx(ctx,'Admin',true,tx=>listRows(tx,`SELECT r.id,r.title,r.status,r.updated_at,r.published_at,c.code AS course_code,c.title AS course_title,t.name AS resource_type_name FROM public.resources r JOIN public.course_offerings o ON o.id=r.offering_id JOIN public.courses c ON c.id=o.course_id JOIN public.resource_types t ON t.id=r.resource_type_id WHERE r.status IN ('hidden','archived') ORDER BY r.updated_at DESC,r.id`,[],input.query));},
  async removeResource(ctx: RequestContext,input: OperationInput<'removeResource'>){return actorTx(ctx,'Admin',false,async(tx,actor)=>{
    const r=(await tx.query('SELECT id,status FROM public.resources WHERE id=$1 FOR UPDATE',[input.params.id])).rows[0];if(!r)throw new AppError(404,'not_found');if(!['hidden','archived'].includes(r.status))throw new AppError(409,'invalid_state');
    await purgeObjects(tx,r.id,ctx.deps.config().STORAGE_QUARANTINE_BUCKET);
    // The current-revision FK is deferred. Cascades remove revisions and claims without an invalid intermediate resource state.
    await tx.query('DELETE FROM public.resources WHERE id=$1',[r.id]);await audit(tx,actor.id,'resource',r.id,'removed',input.body.reason,{previous_status:r.status});
  });},
  async noResultQueries(ctx: RequestContext,input: OperationInput<'noResultQueries'>){return actorTx(ctx,'Admin',true,tx=>listRows(tx,noResultSql,[],input.query));},
  async auditLogs(ctx: RequestContext,input: OperationInput<'auditLogs'>){return actorTx(ctx,'Admin',true,tx=>{const q=input.query;return listRows(tx,`SELECT ${auditFields},${auditName} AS entity_name FROM public.audit_log a LEFT JOIN public.profiles p ON p.id=a.actor_id WHERE ($1::uuid IS NULL OR a.actor_id=$1) AND ($2::text IS NULL OR a.entity_type=$2) AND ($3::uuid IS NULL OR a.entity_id=$3) AND ($4::text IS NULL OR a.action=$4) ORDER BY a.created_at DESC,a.id DESC`,[q.actor_id??null,q.entity_type??null,q.entity_id??null,q.action??null],q);});},
  async stats(ctx: RequestContext){return actorTx(ctx,'Admin',true,async tx=>{
    const users=(await tx.query(`SELECT count(*)::int AS total_users,count(*) FILTER(WHERE app_private.is_active_student(id))::int AS verified_active_users,count(*) FILTER(WHERE suspended_at IS NOT NULL)::int AS suspended_users FROM public.profiles`)).rows[0];
    const resources=(await tx.query(`SELECT count(*) FILTER(WHERE status='published')::int AS published_resources,count(*) FILTER(WHERE status='pending_review')::int AS pending_review_resources,count(*) FILTER(WHERE status IN ('hidden','archived'))::int AS hidden_resources,count(*) FILTER(WHERE status='check_failed')::int AS check_failed_resources FROM public.resources`)).rows[0];
    const requests=(await tx.query(`SELECT (SELECT count(*)::int FROM public.support_requests WHERE status='pending') AS pending_support_requests,(SELECT count(*)::int FROM public.suspension_requests WHERE status='pending') AS pending_suspension_requests,count(*) FILTER(WHERE status='pending_moderator')::int AS pending_catalogue_moderator,count(*) FILTER(WHERE status='pending_admin')::int AS pending_catalogue_admin FROM public.catalogue_requests`)).rows[0];
    return {...users,...resources,...requests,top_no_result_searches:(await tx.query(noResultSql+' LIMIT 10')).rows};
  });},
  async listRoles(ctx: RequestContext){return actorTx(ctx,'Admin',true,async tx=>({items:omitNulls((await tx.query(`SELECT ${roleFields} FROM public.roles r ORDER BY r.is_system DESC,array_position(ARRAY['student','moderator','administrator'],r.code),lower(r.name),r.code`)).rows)}));},
  async createRole(ctx: RequestContext,input: OperationInput<'createRole'>){return actorTx(ctx,'Admin',false,async(tx,actor)=>{
    const b=input.body;const code=roleSlug(b.name);if(!code)throw new AppError(422,'validation_error');
    const created=await tx.query('INSERT INTO public.roles(code,name,description,is_system) VALUES($1,$2,$3,false) ON CONFLICT (code) DO NOTHING',[code,b.name,b.description??'']);
    if(!created.rowCount)throw new AppError(409,'conflict');
    await setPermissions(tx,code,b.permissions);
    await audit(tx,actor.id,'role',roleAuditId(code),'created',b.reason,{role_code:code});return roleRow(tx,code);
  });},
  async updateRole(ctx: RequestContext,input: OperationInput<'updateRole'>){
    const {row,holders}=await actorTx(ctx,'Admin',false,async(tx,actor)=>{
      const b=input.body;const code=input.params.code;await lockedRole(tx,code);
      if(b.expected){
        const {name,description,permissions}=await roleRow(tx,code) as {name:string;description?:string;permissions:Grant[]};
        assertUnchanged({...b.expected,...(b.expected.permissions&&{permissions:grants(b.expected.permissions)})},{name,description,permissions:grants(permissions)});
      }
      if(b.name!==undefined||b.description!==undefined)await tx.query(`UPDATE public.roles SET name=coalesce($2,name),description=CASE WHEN $4 THEN coalesce($3,'') ELSE description END WHERE code=$1`,[code,b.name??null,b.description??null,b.description!==undefined]);
      if(b.permissions)await setPermissions(tx,code,b.permissions);
      await audit(tx,actor.id,'role',roleAuditId(code),'updated',b.reason,{role_code:code});
      const holders=b.permissions?(await tx.query('SELECT user_id FROM public.user_roles WHERE role_code=$1',[code])).rows.map(r=>r.user_id as string):[];
      return {row:await roleRow(tx,code),holders};
    });
    // Authorization reads the database; this only drops any cached actor after commit.
    await Promise.all(holders.map(id=>ctx.deps.invalidateActor(id).catch(()=>{})));return row;
  },
  async deleteRole(ctx: RequestContext,input: OperationInput<'deleteRole'>){return actorTx(ctx,'Admin',false,async(tx,actor)=>{
    const code=input.params.code;await lockedRole(tx,code);
    if((await tx.query('SELECT 1 FROM public.user_roles WHERE role_code=$1 LIMIT 1',[code])).rows.length)throw new AppError(409,'role_in_use');
    await tx.query('DELETE FROM public.roles WHERE code=$1',[code]);
    await audit(tx,actor.id,'role',roleAuditId(code),'deleted',input.body.reason,{role_code:code});
  });},
  async roleUsers(ctx: RequestContext,input: OperationInput<'roleUsers'>){return actorTx(ctx,'Admin',true,async tx=>{
    if(!(await tx.query('SELECT 1 FROM public.roles WHERE code=$1',[input.params.code])).rows.length)throw new AppError(404,'not_found');
    return listRows(tx,`SELECT ${userFields} ${userFrom} WHERE EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=p.id AND role_code=$1) ORDER BY lower(p.display_name),p.id`,[input.params.code],input.query);
  });},
};
