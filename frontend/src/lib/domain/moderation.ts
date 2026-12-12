import 'server-only';
import { settingDefaults } from '../settings';
import type { PoolClient } from 'pg';
import type { Actor } from '../auth';
import type { RequestContext } from '../http';
import type { OperationInput } from '../validation';
import type { ReportedReason } from '../contracts';
import { AppError } from '../errors';
import { actorTx,listRows,omitNulls,audit,auditFields } from './context';
import { resourceFields,resourceJoins,tagsFor,filesFor,cleanFile } from './resources';
import { signCleanGet } from '../minio';
export async function reviewerResource(tx: PoolClient,actor: Actor,id: string,lock=false){
  const r=(await tx.query(`SELECT r.id,r.status,r.uploader_id,r.current_revision_id,o.course_id,
   q.escalation_at,q.escalation_at<=now() AS is_escalated,
   app_private.can_moderate_course($2,o.course_id) AS in_scope FROM public.resources r JOIN public.course_offerings o ON o.id=r.offering_id LEFT JOIN public.moderation_queue q ON q.resource_id=r.id WHERE r.id=$1 AND r.status<>'draft' ${lock?'FOR UPDATE OF r':''}`,[id,actor.id])).rows[0];
  if(!r||(!actor.roles.includes('administrator')&&!r.in_scope))throw new AppError(404,'not_found');
  if(r.is_escalated&&!actor.roles.includes('administrator'))throw new AppError(403,'forbidden');
  return r;
}
export async function queue(tx: PoolClient,actor: Actor,q: OperationInput<'moderationQueue'>['query'],escalated=false){
  return listRows(tx,`SELECT r.id AS resource_id,r.title,r.status,r.uploader_id,p.display_name AS uploader_name,pd.year_tag AS uploader_year_tag,o.course_id,c.code AS course_code,c.title AS course_title,s.abbreviation AS school_abbreviation,tm.season AS term_season,tm.year AS term_year,i.name AS instructor_name,t.name AS resource_type_name,v.content_kind,
   (SELECT count(*)::int FROM public.resource_files WHERE revision_id=v.id) AS file_count,
   (SELECT count(*)::int FROM public.resource_duplicate_flags WHERE resource_id=r.id) AS duplicate_count,
   v.content_check,q.pending_since,q.escalation_at,q.escalation_at<=now() AS is_escalated,(r.uploader_id=$1) AS is_own_upload
   ${resourceJoins} JOIN public.moderation_queue q ON q.resource_id=r.id
   WHERE ($2 OR (app_private.can_moderate_course($1,o.course_id) AND q.escalation_at>now())) AND r.uploader_id<>$1 AND (NOT $3 OR q.escalation_at<=now()) AND ($4::uuid IS NULL OR c.id=$4) AND ($5::uuid IS NULL OR c.school_id=$5)
   ORDER BY q.pending_since,r.id`,[actor.id,actor.roles.includes('administrator'),escalated,q.course_id??null,q.school_id??null],q);
}
const reportCategories=new Set(['wrong_course','duplicate','broken_file_or_link','copyright','inappropriate','other']);
const shortText=(value: unknown)=>typeof value==='string'&&value.trim()?(value.trim().length>200?`${value.trim().slice(0,199)}…`:value.trim()):undefined;
/** Reports store the submitted JSON body; older rows hold plain text. Return a short, display-safe summary. */
export function shortReason(raw: string,created_at: string): ReportedReason{
  try{
    const body=JSON.parse(raw) as {category?:unknown;details?:unknown}|null;
    if(body&&typeof body==='object'&&typeof body.category==='string'&&reportCategories.has(body.category))
      return omitNulls({category:body.category as ReportedReason['category'],details:shortText(body.details),created_at});
  }catch{/* plain-text reason */}
  return omitNulls({details:shortText(raw),created_at});
}
type ReportedRow={latest_reasons:{reason:string;created_at:string}[]}&Record<string,unknown>;
export async function reportedResources(tx: PoolClient,actor: Actor,q: OperationInput<'listReports'>['query']){
  // Open reports: unresolved reports on a resource that is still published or hidden. Same scope as the queue.
  const page=await listRows<ReportedRow>(tx,`SELECT r.id AS resource_id,r.title,r.status,r.uploader_id,p.display_name AS uploader_name,o.course_id,c.code AS course_code,c.title AS course_title,
   coalesce((SELECT array_agg(DISTINCT pr.name ORDER BY pr.name) FROM public.programme_courses pc JOIN public.programmes pr ON pr.id=pc.programme_id WHERE pc.course_id=c.id),'{}') AS programme_names,
   agg.report_count,agg.first_reported_at,agg.last_reported_at,
   (SELECT coalesce(json_agg(json_build_object('reason',x.reason,'created_at',to_char(x.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')) ORDER BY x.created_at DESC,x.user_id),'[]'::json)
     FROM (SELECT reason,created_at,user_id FROM public.resource_reports WHERE resource_id=r.id AND resolved_at IS NULL ORDER BY created_at DESC,user_id LIMIT 3) x) AS latest_reasons
   FROM public.resources r JOIN public.course_offerings o ON o.id=r.offering_id JOIN public.courses c ON c.id=o.course_id JOIN public.profiles p ON p.id=r.uploader_id
   JOIN LATERAL (SELECT count(*)::int AS report_count,min(created_at) AS first_reported_at,max(created_at) AS last_reported_at FROM public.resource_reports WHERE resource_id=r.id AND resolved_at IS NULL) agg ON agg.report_count>0
   WHERE r.status IN ('published','hidden') AND ($2 OR app_private.can_moderate_course($1,o.course_id)) AND r.uploader_id<>$1
     AND ($3::uuid IS NULL OR EXISTS (SELECT 1 FROM public.programme_courses WHERE course_id=o.course_id AND programme_id=$3))
   ORDER BY agg.report_count DESC,agg.first_reported_at,r.id`,[actor.id,actor.roles.includes('administrator'),q.programme_id??null],q);
  return {...page,items:page.items.map(item=>({...item,latest_reasons:item.latest_reasons.map(x=>shortReason(x.reason,x.created_at))}))};
}
async function resolveReports(tx: PoolClient,actor: Actor,resourceId: string,reason: string,decision?: string){
  const rows=(await tx.query('UPDATE public.resource_reports SET resolved_at=now(),resolved_by=$2,resolution_reason=$3 WHERE resource_id=$1 AND resolved_at IS NULL RETURNING user_id',[resourceId,actor.id,reason])).rows;
  if(rows.length)await audit(tx,actor.id,'resource',resourceId,'reports_dismissed',reason,{dismissed_count:rows.length,...(decision?{decision}:{})});
  return rows.length;
}
export const operations = {
  async moderationQueue(ctx: RequestContext,input: OperationInput<'moderationQueue'>){return actorTx(ctx,'Reviewer',true,(tx,actor)=>queue(tx,actor,input.query));},
  async listReports(ctx: RequestContext,input: OperationInput<'listReports'>){return actorTx(ctx,'Reviewer',true,(tx,actor)=>reportedResources(tx,actor,input.query));},
  async dismissReports(ctx: RequestContext,input: OperationInput<'dismissReports'>){
    return actorTx(ctx,'Reviewer',false,async(tx,actor)=>{
      const r=await reviewerResource(tx,actor,input.params.resourceId,true);
      if(r.uploader_id===actor.id)throw new AppError(403,'forbidden');
      if(r.status!=='published'&&r.status!=='hidden')throw new AppError(409,'invalid_state');
      const count=await resolveReports(tx,actor,r.id,input.body.reason);
      if(!count)throw new AppError(409,'invalid_state');
      return {resource_id:r.id,dismissed_count:count};
    });
  },
  async moderationDetail(ctx: RequestContext,input: OperationInput<'moderationDetail'>){
    return actorTx(ctx,'Reviewer',true,async(tx,actor)=>{
      const r=await reviewerResource(tx,actor,input.params.id);
      const row=(await tx.query(`SELECT ${resourceFields},r.id AS resource_id,v.id AS revision_id,v.revision_number,v.content_check,r.pending_since,q.escalation_at,coalesce(q.escalation_at<=now(),false) AS is_escalated,r.uploader_id=$1 AS is_own_upload ${resourceJoins} LEFT JOIN public.moderation_queue q ON q.resource_id=r.id WHERE r.id=$2`,[actor.id,r.id])).rows[0];
      const flags=(await tx.query(`SELECT f.candidate_resource_id,r.title AS candidate_title,r.status AS candidate_status,f.similarity,f.created_at FROM public.resource_duplicate_flags f JOIN public.resources r ON r.id=f.candidate_resource_id JOIN public.course_offerings o ON o.id=r.offering_id WHERE f.resource_id=$1 AND (r.status='published' OR $3 OR app_private.can_moderate_course($2,o.course_id)) ORDER BY f.similarity DESC,r.id`,[r.id,actor.id,actor.roles.includes('administrator')])).rows;
      const reports=(await tx.query('SELECT x.user_id AS reporter_id,p.display_name AS reporter_name,x.reason,x.created_at,x.resolved_at,x.resolution_reason FROM public.resource_reports x JOIN public.profiles p ON p.id=x.user_id WHERE x.resource_id=$1 ORDER BY x.created_at,x.user_id',[r.id])).rows;
      const history=(await tx.query(`SELECT ${auditFields} FROM public.audit_log a LEFT JOIN public.profiles p ON p.id=a.actor_id WHERE a.entity_type='resource' AND a.entity_id=$1 ORDER BY a.created_at DESC,a.id DESC LIMIT 100`,[r.id])).rows;
      return omitNulls({...row,files:await filesFor(tx,r.current_revision_id),tags:(await tagsFor(tx,r.id)).map(t=>t.name),duplicate_flags:flags,reports,audit_history:history});
    });
  },
  async moderationPreview(ctx: RequestContext,input: OperationInput<'moderationPreview'>){
    return actorTx(ctx,'Reviewer',false,async(tx,actor)=>{
      const r=await reviewerResource(tx,actor,input.params.id,true);
      if(r.status!=='pending_review'||r.uploader_id===actor.id)throw new AppError(403,'forbidden');
      const f=await cleanFile(tx,input.params.fileId,r.current_revision_id);if(!['pdf','jpg','png'].includes(f.detected_format))throw new AppError(422,'validation_error');
      const expires=new Date(Date.now()+(ctx.settings ?? settingDefaults)['downloads.url_seconds'] * 1000),url=await signCleanGet({key:f.object_key,originalName:f.original_name,format:f.detected_format,disposition:'inline',expiresAt:expires});
      await audit(tx,actor.id,'resource',r.id,'previewed',undefined,{file_id:f.id});return {file_id:f.id,url,expires_at:expires.toISOString()};
    });
  },
  async reviewResource(ctx: RequestContext,input: OperationInput<'reviewResource'>){
    return actorTx(ctx,'Reviewer',false,async(tx,actor)=>{
      const r=await reviewerResource(tx,actor,input.params.id,true),b=input.body;
      await tx.query('SELECT app_private.review_resource($1,$2,$3,$4)',[actor.id,r.id,b.decision,b.reason??null]);
      // A moderator hide or archive acts on the reports too; the automatic threshold hide leaves them open.
      if(b.decision==='hidden'||b.decision==='archived')await resolveReports(tx,actor,r.id,b.reason??`Resource ${b.decision} by a moderator`,b.decision);
      return {resource_id:r.id,status:b.decision};
    });
  },
  async resourceHistory(ctx: RequestContext,input: OperationInput<'resourceHistory'>){return actorTx(ctx,'Reviewer',true,async(tx,actor)=>{await reviewerResource(tx,actor,input.params.id);return listRows(tx,`SELECT ${auditFields} FROM public.audit_log a LEFT JOIN public.profiles p ON p.id=a.actor_id WHERE a.entity_type='resource' AND a.entity_id=$1 ORDER BY a.created_at DESC,a.id DESC`,[input.params.id],input.query);});},
};
