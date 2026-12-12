import 'server-only';
import { settingDefaults } from '../settings';
import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import type { RequestContext } from '../http';
import type { OperationInput } from '../validation';
import type { OfferingChoice, ResourceFileView, ResourceRevisionView, ContributionDetail, FileFormat } from '../contracts';
import { AppError } from '../errors';
import { studentSchool } from '../student-email';
import type { Actor } from '../auth';
import * as storage from '../minio';
import { actorTx, audit, listRows, omitNulls } from './context';

const summary = 'r.id,r.title,r.status,r.updated_at,r.published_at,c.code AS course_code,c.title AS course_title,t.name AS resource_type_name';
const summaryFrom = 'FROM public.resources r LEFT JOIN public.course_offerings o ON o.id=r.offering_id LEFT JOIN public.courses c ON c.id=o.course_id LEFT JOIN public.resource_types t ON t.id=r.resource_type_id';
// What held a revision for a moderator. The scores stay out: they would show an uploader how to get under the limit.
const contentFlags = `to_jsonb(array_remove(ARRAY[
  CASE WHEN (v.content_check->>'text_score')::float8>=(v.content_check->>'text_threshold')::float8 THEN 'text' END,
  CASE WHEN (v.content_check->>'image_score')::float8>=(v.content_check->>'image_threshold')::float8 THEN 'image' END],NULL))`;
const resourceColumns = 'id,uploader_id,offering_id,resource_type_id,title,description,status,current_revision_id,first_submitted_at,pending_since,published_at,created_at,updated_at';
export const resourceJoins = `FROM public.resources r JOIN public.course_offerings o ON o.id=r.offering_id
 JOIN public.courses c ON c.id=o.course_id JOIN public.schools s ON s.id=c.school_id
 JOIN public.profiles p ON p.id=r.uploader_id JOIN public.profile_directory pd ON pd.id=p.id
 JOIN public.resource_types t ON t.id=r.resource_type_id JOIN public.resource_revisions v ON v.id=r.current_revision_id
 LEFT JOIN public.terms tm ON tm.id=o.term_id LEFT JOIN public.instructors i ON i.id=o.instructor_id`;
export const resourceFields = `r.id,r.title,r.description,r.status,r.uploader_id,p.display_name AS uploader_name,pd.year_tag AS uploader_year_tag,
 r.offering_id,o.course_id,c.code AS course_code,c.title AS course_title,c.school_id,s.abbreviation AS school_abbreviation,
 o.term_id,tm.season AS term_season,tm.year AS term_year,o.instructor_id,i.name AS instructor_name,r.resource_type_id,t.name AS resource_type_name,
 v.content_kind,v.link_url,r.published_at,r.updated_at,
 (SELECT count(*)::int FROM public.helpful_votes WHERE resource_id=r.id) AS helpful_count,
 (SELECT count(*)::int FROM public.bookmarks WHERE resource_id=r.id) AS bookmark_count,
 (SELECT count(*)::int FROM public.resource_downloads d JOIN public.resource_files f ON f.id=d.file_id JOIN public.resource_revisions rv ON rv.id=f.revision_id WHERE rv.resource_id=r.id) AS download_count,
 EXISTS(SELECT 1 FROM public.bookmarks WHERE resource_id=r.id AND user_id=$1) AS is_bookmarked,
 EXISTS(SELECT 1 FROM public.helpful_votes WHERE resource_id=r.id AND user_id=$1) AS has_voted_helpful`;
export async function tagsFor(tx: PoolClient, id: string) {
  return (await tx.query('SELECT t.id,t.name FROM public.resource_tags rt JOIN public.tags t ON t.id=rt.tag_id WHERE rt.resource_id=$1 ORDER BY t.name,t.id',[id])).rows;
}
export async function filesFor(tx: PoolClient, revisionId: string): Promise<ResourceFileView[]> {
  const rows = (await tx.query(`SELECT f.id,f.revision_id,f.slot,f.original_name,f.byte_size::float8,f.storage_state,f.upload_completed_at,f.detected_format,f.sha256,f.antivirus_result,f.check_status,f.extracted_pages,f.created_at,
   CASE WHEN EXISTS(SELECT 1 FROM public.resource_files d JOIN public.resources r ON r.current_revision_id=d.revision_id WHERE d.id=f.duplicate_of_file_id AND r.status='published') THEN f.duplicate_of_file_id END AS duplicate_of_file_id
   FROM public.resource_files f WHERE f.revision_id=$1 ORDER BY f.slot,f.id`,[revisionId])).rows;
  return omitNulls(rows) as ResourceFileView[];
}
async function revisionFor(tx: PoolClient, id: string): Promise<ResourceRevisionView> {
  const row = (await tx.query(`SELECT v.id,v.resource_id,v.revision_number,v.content_kind,v.link_url,v.sharing_rights_confirmed_at,v.check_status,v.created_at,j.state AS check_job_state,
    CASE WHEN j.last_error IS NOT NULL THEN 'File checks failed. Please retry with a new revision.' END AS check_last_error
    FROM public.resource_revisions v LEFT JOIN public.file_check_jobs j ON j.revision_id=v.id WHERE v.id=$1`,[id])).rows[0];
  if (!row) throw new AppError(404,'not_found');
  return omitNulls({...row,files:await filesFor(tx,id)}) as ResourceRevisionView;
}
export async function contributionFor(tx: PoolClient, id: string): Promise<ContributionDetail> {
  const row = (await tx.query(`SELECT ${resourceColumns} FROM public.resources WHERE id=$1`,[id])).rows[0];
  if (!row) throw new AppError(404,'not_found');
  const revisions: ResourceRevisionView[] = [];
  for (const v of (await tx.query('SELECT id FROM public.resource_revisions WHERE resource_id=$1 ORDER BY revision_number DESC',[id])).rows) revisions.push(await revisionFor(tx,v.id));
  const requests = (await tx.query(`SELECT id,kind,proposed_name,proposed_code,status,review_reason,coalesce(resolved_course_id,resolved_instructor_id,resolved_term_id,resolved_resource_type_id) AS resolved_id,created_at,reviewed_at FROM public.catalogue_requests WHERE resource_id=$1 ORDER BY created_at,id`,[id])).rows;
  const flags = (await tx.query(`SELECT f.candidate_resource_id,r.title AS candidate_title,f.similarity FROM public.resource_duplicate_flags f JOIN public.resources r ON r.id=f.candidate_resource_id WHERE f.resource_id=$1 AND r.status='published' ORDER BY f.similarity DESC,r.id`,[id])).rows;
  const review = (await tx.query("SELECT action AS last_review_action,reason AS last_review_reason FROM public.audit_log WHERE entity_type='resource' AND entity_id=$1 AND action IN ('published','changes_requested','rejected','hidden','archived') ORDER BY created_at DESC,id DESC LIMIT 1",[id])).rows[0];
  const check = (await tx.query(`SELECT ${contentFlags} AS content_flags FROM public.resource_revisions v WHERE v.id=$1 AND v.content_check IS NOT NULL`,[row.current_revision_id])).rows[0];
  return omitNulls({...row,...check,tags:await tagsFor(tx,id),revisions,current_revision:revisions.find(v=>v.id===row.current_revision_id),catalogue_requests:requests,duplicate_flags:flags,...review}) as ContributionDetail;
}
export async function ownedResource(tx: PoolClient, actorId: string, id: string, lock = true) {
  const row = (await tx.query(`SELECT ${resourceColumns} FROM public.resources WHERE id=$1 AND uploader_id=$2${lock?' FOR UPDATE':''}`,[id,actorId])).rows[0];
  if (!row) throw new AppError(404,'not_found');
  return row;
}
async function editableRevision(tx: PoolClient, resourceId: string, revisionId: string) {
  const row = (await tx.query(`SELECT v.id,v.content_kind FROM public.resource_revisions v WHERE v.id=$1 AND v.resource_id=$2
    AND NOT EXISTS(SELECT 1 FROM public.resource_submissions WHERE revision_id=v.id) FOR UPDATE`,[revisionId,resourceId])).rows[0];
  if (!row) throw new AppError(409,'invalid_state');
  return row;
}
export async function activeChoices(tx: PoolClient, offeringId?: string | null, typeId?: string | null) {
  if (offeringId && !(await tx.query(`SELECT o.id FROM public.course_offerings o JOIN public.courses c ON c.id=o.course_id JOIN public.schools s ON s.id=c.school_id JOIN public.campuses a ON a.id=s.campus_id
    WHERE o.id=$1 AND c.is_active AND s.is_active AND a.is_active AND (o.instructor_id IS NULL OR EXISTS(SELECT 1 FROM public.instructors i JOIN public.instructor_schools x ON x.instructor_id=i.id WHERE i.id=o.instructor_id AND i.is_active AND x.school_id=c.school_id)) FOR SHARE OF o,c,s,a`,[offeringId])).rows.length) throw new AppError(422,'invalid_catalogue_choice');
  if (typeId && !(await tx.query('SELECT id FROM public.resource_types WHERE id=$1 AND is_active FOR SHARE',[typeId])).rows.length) throw new AppError(422,'invalid_catalogue_choice');
}
/**
 * Offering for an uploader's course, term and instructor, created when nobody has used that
 * combination before. The unique key treats missing values as equal, so it never duplicates.
 * Callers still run activeChoices and assertUploadSchool, which roll the insert back on refusal.
 */
export async function offeringFor(tx: PoolClient, actorId: string, choice: OfferingChoice): Promise<string> {
  const values = [choice.course_id, choice.term_id ?? null, choice.instructor_id ?? null];
  const find = async () => (await tx.query<{ id: string }>('SELECT id FROM public.course_offerings WHERE course_id=$1 AND term_id IS NOT DISTINCT FROM $2::uuid AND instructor_id IS NOT DISTINCT FROM $3::uuid', values)).rows[0]?.id;
  const existing = await find();
  if (existing) return existing;
  const created = (await tx.query<{ id: string }>(`INSERT INTO public.course_offerings(course_id,term_id,instructor_id)
    SELECT c.id,$2::uuid,$3::uuid FROM public.courses c WHERE c.id=$1
      AND ($2::uuid IS NULL OR EXISTS(SELECT 1 FROM public.terms WHERE id=$2::uuid))
      AND ($3::uuid IS NULL OR EXISTS(SELECT 1 FROM public.instructors WHERE id=$3::uuid))
    ON CONFLICT DO NOTHING RETURNING id`, values)).rows[0]?.id;
  if (created) {
    await audit(tx, actorId, 'course_offering', created, 'created', 'Created from a student upload');
    return created;
  }
  // Another upload may have created the same offering in the meantime.
  const raced = await find();
  if (!raced) throw new AppError(422, 'invalid_catalogue_choice');
  return raced;
}
/**
 * Upload school lock: a student whose verified email domain maps to a school uploads only
 * for that school or a school approved through a school_change request. A student-pattern address
 * on student.nust.edu.pk is locked by its school suffix. Other central domains (no mapping) and built-in administrators and moderators are not locked.
 */
export async function assertUploadSchool(tx: PoolClient, actor: Pick<Actor,'id'|'roles'>, offeringId?: string | null) {
  if (!offeringId || actor.roles.some(role => role === 'administrator' || role === 'moderator')) return;
  const row = (await tx.query<{school_id:string;locked_school_id:string|null;email:string|null;approved:boolean}>(`SELECT c.school_id,e.school_id AS locked_school_id,
    CASE WHEN u.email_confirmed_at IS NOT NULL THEN u.email END AS email,
    EXISTS(SELECT 1 FROM public.school_change_overrides x WHERE x.user_id=u.id AND x.email_domain=lower(split_part(u.email,'@',2)) AND x.school_id=c.school_id) AS approved
    FROM app_private.auth_user($1) u JOIN public.course_offerings o ON o.id=$2 JOIN public.courses c ON c.id=o.course_id
    LEFT JOIN public.allowed_email_domains e ON e.domain=lower(split_part(u.email,'@',2)) AND u.email_confirmed_at IS NOT NULL`,[actor.id,offeringId])).rows[0];
  const locked = row && (row.locked_school_id ?? await studentSchool(tx,row.email));
  if (locked && locked !== row.school_id && !row.approved) throw new AppError(403,'school_locked');
}
async function replaceTags(tx: PoolClient, id: string, ids: string[]) {
  if ((await tx.query('SELECT id FROM public.tags WHERE id=ANY($1::uuid[]) AND is_active FOR SHARE',[ids])).rows.length!==ids.length) throw new AppError(422,'validation_error');
  await tx.query('DELETE FROM public.resource_tags WHERE resource_id=$1',[id]);
  await tx.query('INSERT INTO public.resource_tags(resource_id,tag_id) SELECT $1,unnest($2::uuid[])',[id,ids]);
}
export async function purgeObjects(tx: PoolClient, resourceId: string, quarantine: string) {
  const sessions = await tx.query(`SELECT s.id FROM public.upload_sessions s JOIN public.resource_files f ON f.id=s.file_id JOIN public.resource_revisions v ON v.id=f.revision_id WHERE v.resource_id=$1 AND s.expires_at>=clock_timestamp()`,[resourceId]);
  if (sessions.rows.length) throw new AppError(409,'upload_not_finalized');
  const files = (await tx.query('SELECT f.id,f.revision_id,f.storage_container,f.object_key,f.storage_state FROM public.resource_files f JOIN public.resource_revisions v ON v.id=f.revision_id WHERE v.resource_id=$1 ORDER BY f.id',[resourceId])).rows;
  for (const f of files) {
    if (f.storage_state!=='deleted') await storage.deleteObject(f.storage_container,f.object_key);
    const c=quarantine;
    await storage.deleteObject(c,`${resourceId}/${f.id}`);
    await storage.deleteObject(c,`${resourceId}/${f.revision_id}/${f.id}`);
  }
}
export async function cleanFile(tx: PoolClient, id: string, revisionId: string) {
  const f = (await tx.query(`SELECT id,object_key,original_name,detected_format FROM public.resource_files WHERE id=$1 AND revision_id=$2 AND storage_state='clean' AND check_status='passed' AND antivirus_result='clean' FOR SHARE`,[id,revisionId])).rows[0];
  if (!f) throw new AppError(404,'not_found');
  return f as {id:string;object_key:string;original_name:string;detected_format:FileFormat};
}
export const operations = {
  async listUserResources(ctx: RequestContext,input: OperationInput<'listUserResources'>) {
    return actorTx(ctx,'Student',true,tx=>listRows(tx,`SELECT ${summary} ${summaryFrom} WHERE r.uploader_id=$1 AND r.status='published' ORDER BY r.published_at DESC,r.id DESC`,[input.params.id],input.query));
  },
  async getQuota(ctx: RequestContext) {
    return actorTx(ctx,'Student',true,async(tx,actor)=>(await tx.query(`SELECT coalesce(u.submission_count,0) AS used_today,c.daily_upload_limit AS daily_limit,greatest(c.daily_upload_limit-coalesce(u.submission_count,0),0) AS remaining_today,c.upload_timezone AS timezone,to_char(timezone(c.upload_timezone,now())::date,'YYYY-MM-DD') AS upload_date FROM public.platform_settings c LEFT JOIN public.upload_daily_usage u ON u.user_id=$1 AND u.upload_date=timezone(c.upload_timezone,now())::date`,[actor.id])).rows[0]);
  },
  async listMyResources(ctx: RequestContext,input: OperationInput<'listMyResources'>) {
    return actorTx(ctx,'Student',true,(tx,actor)=>listRows(tx,`SELECT ${summary},(SELECT ${contentFlags} FROM public.resource_revisions v WHERE v.id=r.current_revision_id AND v.content_check IS NOT NULL) AS content_flags ${summaryFrom} WHERE r.uploader_id=$1 AND ($2::text IS NULL OR r.status=$2) ORDER BY r.updated_at DESC,r.id DESC`,[actor.id,input.query.status??null],input.query));
  },
  async createDraft(ctx: RequestContext,input: OperationInput<'createDraft'>) {
    return actorTx(ctx,'Student',false,async(tx,actor)=>{
      const b=input.body,offeringId=b.offering?await offeringFor(tx,actor.id,b.offering):b.offering_id;
      await activeChoices(tx,offeringId,b.resource_type_id); await assertUploadSchool(tx,actor,offeringId);
      const r=(await tx.query('INSERT INTO public.resources(uploader_id,offering_id,resource_type_id,title,description) VALUES($1,$2,$3,$4,$5) RETURNING id',[actor.id,offeringId??null,b.resource_type_id??null,b.title??null,b.description??null])).rows[0];
      await replaceTags(tx,r.id,b.tag_ids??[]); return contributionFor(tx,r.id);
    });
  },
  async manageContribution(ctx: RequestContext,input: OperationInput<'manageContribution'>) {
    return actorTx(ctx,'Owner',true,async(tx,actor)=>{await ownedResource(tx,actor.id,input.params.id,false);return contributionFor(tx,input.params.id);});
  },
  async updateDraft(ctx: RequestContext,input: OperationInput<'updateDraft'>) {
    return actorTx(ctx,'Owner',false,async(tx,actor)=>{
      const r=await ownedResource(tx,actor.id,input.params.id);if(!['draft','changes_requested'].includes(r.status))throw new AppError(409,'invalid_state');
      const b=input.body,offeringId=b.offering?await offeringFor(tx,actor.id,b.offering):b.offering_id;
      await activeChoices(tx,offeringId??r.offering_id,b.resource_type_id??r.resource_type_id);await assertUploadSchool(tx,actor,offeringId);
      await tx.query('UPDATE public.resources SET offering_id=$2,resource_type_id=$3,title=$4,description=$5 WHERE id=$1',[r.id,offeringId??r.offering_id,b.resource_type_id??r.resource_type_id,b.title??r.title,b.description??r.description]);
      if(b.tag_ids)await replaceTags(tx,r.id,b.tag_ids);return contributionFor(tx,r.id);
    });
  },
  async deleteDraft(ctx: RequestContext,input: OperationInput<'deleteDraft'>) {
    return actorTx(ctx,'Owner',false,async(tx,actor)=>{
      const r=await ownedResource(tx,actor.id,input.params.id);if(r.status!=='draft'||(await tx.query('SELECT id FROM public.resource_submissions WHERE resource_id=$1',[r.id])).rows.length)throw new AppError(409,'invalid_state');
      await purgeObjects(tx,r.id,ctx.deps.config().STORAGE_QUARANTINE_BUCKET);await tx.query('UPDATE public.resources SET current_revision_id=NULL WHERE id=$1',[r.id]);await tx.query('DELETE FROM public.resources WHERE id=$1',[r.id]);
    });
  },
  async editMetadata(ctx: RequestContext,input: OperationInput<'editMetadata'>) {
    return actorTx(ctx,'Owner',false,async(tx,actor)=>{await ownedResource(tx,actor.id,input.params.id);const b=input.body;await tx.query('SELECT app_private.edit_contribution($1,$2,$3,$4,$5)',[actor.id,input.params.id,b.title,b.description??null,b.tag_ids]);return contributionFor(tx,input.params.id);});
  },
  async createRevision(ctx: RequestContext,input: OperationInput<'createRevision'>) {
    return actorTx(ctx,'Owner',false,async(tx,actor)=>{
      const r=await ownedResource(tx,actor.id,input.params.id);if(!['draft','published','changes_requested','rejected','check_failed','archived'].includes(r.status))throw new AppError(409,'invalid_state');
      const b=input.body; const v=(await tx.query(`INSERT INTO public.resource_revisions(resource_id,revision_number,content_kind,link_url,sharing_rights_confirmed_at) SELECT $1,coalesce(max(revision_number),0)+1,$2,$3,CASE WHEN $4 THEN clock_timestamp() END FROM public.resource_revisions WHERE resource_id=$1 RETURNING id`,[r.id,b.content_kind,b.link_url??null,b.confirm_sharing_rights])).rows[0];
      if(r.status==='draft')await tx.query('UPDATE public.resources SET current_revision_id=$2 WHERE id=$1',[r.id,v.id]);return revisionFor(tx,v.id);
    });
  },
  async uploadURL(ctx: RequestContext,input: OperationInput<'uploadURL'>) {
    return actorTx(ctx,'Owner',false,async(tx,actor)=>{
      const p=input.params,b=input.body;await ownedResource(tx,actor.id,p.id);const v=await editableRevision(tx,p.id,p.revisionId);if(v.content_kind!=='files')throw new AppError(409,'invalid_state');
      const policy = ctx.settings ?? settingDefaults;
      const format = b.original_name.slice(b.original_name.lastIndexOf('.') + 1).toLowerCase().replace(/^jpeg$/, 'jpg');
      if (!policy['uploads.enabled'] || b.byte_size > policy['uploads.max_bytes'] ||
          b.slot > policy['uploads.max_files'] || !policy['uploads.formats'].includes(format)) {
        throw new AppError(422, 'validation_error', { file: 'File exceeds the current upload policy' });
      }
      const fileId=randomUUID(),key=`${p.id}/${fileId}`,c=ctx.deps.config();
      // Use database wall time for the session; storage signing cannot outlive this expiry.
      const session=(await tx.query(`INSERT INTO public.resource_files(id,revision_id,slot,original_name,byte_size,storage_provider,storage_container,object_key) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,[fileId,p.revisionId,b.slot,b.original_name,b.byte_size,c.STORAGE_PROVIDER,c.STORAGE_QUARANTINE_BUCKET,key])).rows[0];
      const s=(await tx.query(`INSERT INTO public.upload_sessions(file_id,requested_by,created_at,expires_at) SELECT $1,$2,stamp,stamp+($3::int*interval '1 millisecond') FROM (SELECT clock_timestamp() AS stamp) n RETURNING id,expires_at`,[session.id,actor.id,policy['uploads.url_seconds'] * 1000])).rows[0];
      const expires=new Date(s.expires_at); const upload=await storage.createUpload({key,byteSize:b.byte_size,contentType:b.content_type??'application/octet-stream',expiresAt:expires});
      return {session_id:s.id,file_id:fileId,revision_id:p.revisionId,slot:b.slot,upload,expires_at:expires.toISOString()};
    });
  },
  async completeUpload(ctx: RequestContext,input: OperationInput<'completeUpload'>) {
    return actorTx(ctx,'Owner',false,async(tx,actor)=>{
      const p=input.params;await ownedResource(tx,actor.id,p.id);await editableRevision(tx,p.id,p.revisionId);
      const f=(await tx.query(`SELECT f.id,f.object_key,f.byte_size,s.created_at,s.expires_at,s.completed_at FROM public.resource_files f JOIN public.upload_sessions s ON s.file_id=f.id WHERE f.id=$1 AND f.revision_id=$2 AND s.id=$3 AND s.requested_by=$4 FOR UPDATE OF f,s`,[p.fileId,p.revisionId,input.body.session_id,actor.id])).rows[0];
      if(!f)throw new AppError(404,'not_found');
      // No need to wait for the signed PUT to expire: the checked bytes are copied by ETag to a key
      // no client can write, so a later PUT on the old link only changes the unused source object.
      if(!f.completed_at){
        const head=await storage.headQuarantine(f.object_key);const modified=head.lastModified.getTime();
        // S3 LastModified has second precision. The signed URL starts in the session's creation second.
        if(head.size!==Number(f.byte_size)||!Number.isFinite(modified)||modified<Math.floor(new Date(f.created_at).getTime()/1000)*1000||modified>new Date(f.expires_at).getTime())throw new AppError(422,'invalid_upload');
        const pinned=`${p.id}/${p.revisionId}/${p.fileId}`;
        await storage.pinQuarantine(f.object_key,pinned,head.etag);
        // Preserve PostgreSQL microseconds when the PUT occurred in the creation second.
        await tx.query('UPDATE public.upload_sessions SET completed_at=greatest(created_at,$2::timestamptz) WHERE id=$1',[input.body.session_id,head.lastModified]);
        await tx.query('UPDATE public.resource_files SET upload_completed_at=(SELECT completed_at FROM public.upload_sessions WHERE id=$2),object_key=$3 WHERE id=$1',[p.fileId,input.body.session_id,pinned]);
      }
      return (await filesFor(tx,p.revisionId)).find(f=>f.id===p.fileId)!;
    });
  },
  async removeDraftFile(ctx: RequestContext,input: OperationInput<'removeDraftFile'>) {
    return actorTx(ctx,'Owner',false,async(tx,actor)=>{
      const p=input.params;await ownedResource(tx,actor.id,p.id);await editableRevision(tx,p.id,p.revisionId);
      const f=(await tx.query('SELECT id,storage_container,object_key FROM public.resource_files WHERE id=$1 AND revision_id=$2 FOR UPDATE',[p.fileId,p.revisionId])).rows[0];if(!f)throw new AppError(404,'not_found');
      if((await tx.query('SELECT id FROM public.upload_sessions WHERE file_id=$1 AND expires_at>=clock_timestamp()',[p.fileId])).rows.length)throw new AppError(409,'upload_not_finalized');
      await storage.deleteObject(f.storage_container,f.object_key);
      await storage.deleteObject(ctx.deps.config().STORAGE_QUARANTINE_BUCKET,`${p.id}/${p.fileId}`);
      await storage.deleteObject(ctx.deps.config().STORAGE_QUARANTINE_BUCKET,`${p.id}/${p.revisionId}/${p.fileId}`);
      await tx.query('DELETE FROM public.resource_files WHERE id=$1',[p.fileId]);
    });
  },
  async submitResource(ctx: RequestContext,input: OperationInput<'submitResource'>) {
    return actorTx(ctx,'Owner',false,async(tx,actor)=>{
      const r=await ownedResource(tx,actor.id,input.params.id),b=input.body;
      const previous=(await tx.query('SELECT id,resource_id,revision_id,submitted_by FROM public.resource_submissions WHERE idempotency_key=$1',[b.idempotency_key])).rows[0];
      if(previous){if(previous.resource_id!==r.id||previous.submitted_by!==actor.id||(b.revision_id&&b.revision_id!==previous.revision_id))throw new AppError(409,'idempotency_conflict');return {submission_id:previous.id,resource:await contributionFor(tx,r.id)};}
      await activeChoices(tx,r.offering_id,r.resource_type_id);await assertUploadSchool(tx,actor,r.offering_id);
      // Every requested choice must be approved and explicitly selected on the draft before submit.
      const unresolved=(await tx.query(`SELECT q.id FROM public.catalogue_requests q LEFT JOIN public.course_offerings o ON o.id=$2 WHERE q.resource_id=$1 AND (q.status<>'approved' OR CASE q.kind WHEN 'course' THEN q.resolved_course_id IS DISTINCT FROM o.course_id WHEN 'instructor' THEN q.resolved_instructor_id IS DISTINCT FROM o.instructor_id WHEN 'term' THEN q.resolved_term_id IS DISTINCT FROM o.term_id WHEN 'resource_type' THEN q.resolved_resource_type_id IS DISTINCT FROM $3::uuid END)`,[r.id,r.offering_id,r.resource_type_id])).rows;
      if(unresolved.length)throw new AppError(409,'unresolved_catalogue_choice');
      const submission=(await tx.query('SELECT app_private.submit_resource($1,$2,$3,$4) AS id',[actor.id,r.id,b.idempotency_key,b.revision_id??null])).rows[0];
      return {submission_id:submission.id,resource:await contributionFor(tx,r.id)};
    });
  },
  async getResource(ctx: RequestContext,input: OperationInput<'getResource'>) {
    return actorTx(ctx,'Student',true,async(tx,actor)=>{
      const r=(await tx.query(`SELECT ${resourceFields},r.current_revision_id,EXISTS(SELECT 1 FROM public.resource_reports WHERE resource_id=r.id AND user_id=$1) AS has_reported,(r.uploader_id=$1) AS is_owner ${resourceJoins} WHERE r.id=$2 AND r.status='published' AND v.check_status='passed'`,[actor.id,input.params.id])).rows[0];
      if(!r)throw new AppError(404,'not_found');const {current_revision_id,...publicRow}=r;return omitNulls({...publicRow,files:await filesFor(tx,current_revision_id),tags:await tagsFor(tx,r.id)});
    });
  },
  async relatedResources(ctx: RequestContext,input: OperationInput<'relatedResources'>) {
    return actorTx(ctx,'Student',true,async(tx)=>{
      const r=(await tx.query("SELECT o.course_id FROM public.resources r JOIN public.course_offerings o ON o.id=r.offering_id WHERE r.id=$1 AND r.status='published'",[input.params.id])).rows[0];if(!r)throw new AppError(404,'not_found');
      return listRows(tx,`SELECT r.id,r.title,t.name AS resource_type_name,tm.season AS term_season,tm.year AS term_year,i.name AS instructor_name,(SELECT count(*)::int FROM public.helpful_votes WHERE resource_id=r.id) AS helpful_count,r.published_at FROM public.resources r JOIN public.course_offerings o ON o.id=r.offering_id JOIN public.resource_types t ON t.id=r.resource_type_id LEFT JOIN public.terms tm ON tm.id=o.term_id LEFT JOIN public.instructors i ON i.id=o.instructor_id WHERE r.status='published' AND o.course_id=$1 AND r.id<>$2 ORDER BY helpful_count DESC,r.published_at DESC,r.id`,[r.course_id,input.params.id],input.query);
    });
  },
  async downloadURL(ctx: RequestContext,input: OperationInput<'downloadURL'>) {
    return actorTx(ctx,'Student',false,async(tx,actor)=>{
      const r=(await tx.query("SELECT current_revision_id FROM public.resources WHERE id=$1 AND status='published' FOR SHARE",[input.params.id])).rows[0];if(!r)throw new AppError(404,'not_found');
      const f=await cleanFile(tx,input.params.fileId,r.current_revision_id),disposition=input.body.disposition??'attachment';
      const d=(await tx.query(`INSERT INTO public.resource_downloads(user_id,file_id,created_at,expires_at) SELECT $1,$2,stamp,stamp+($3::int*interval '1 millisecond') FROM (SELECT clock_timestamp() AS stamp) n RETURNING id,expires_at`,[actor.id,f.id,(ctx.settings ?? settingDefaults)['downloads.url_seconds'] * 1000])).rows[0];
      const expires=new Date(d.expires_at);
      const url=await storage.signCleanGet({key:f.object_key,originalName:f.original_name,format:f.detected_format,disposition,expiresAt:expires});
      return {download_id:d.id,file_id:f.id,url,expires_at:expires.toISOString(),disposition};
    });
  },
};
