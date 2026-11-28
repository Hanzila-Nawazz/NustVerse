import 'server-only';
import type { RequestContext } from '../http';
import type { OperationInput } from '../validation';
import { actorTx,omitNulls } from './context';
import { AppError } from '../errors';
import { listResponse } from '../pagination';
import { resourceFields,resourceJoins } from './resources';
export const operations = {
  async search(ctx: RequestContext,input: OperationInput<'search'>){
    const q=input.query;
    if(!ctx.actor)throw new AppError(401,'unauthorized');
    // Optional anonymous analytics is the only write in this repeatable-read snapshot.
    if(ctx.deps.config().SEARCH_LOG_NO_RESULTS){
      return ctx.deps.withTx(async tx=>{
        const {loadActor,authorize}=await import('../auth');const actor=await loadActor(tx,ctx.actor!.id);await authorize(actor,'Student');
        const output=await searchIn(tx,actor.id,q);if(q.q&&!output.items.length)await tx.query('INSERT INTO public.search_no_results(query) VALUES($1)',[q.q]);return output;
      },{signal:ctx.signal,repeatableRead:true});
    }
    return actorTx(ctx,'Student',true,(tx,actor)=>searchIn(tx,actor.id,q));
  },
  async suggestions(ctx: RequestContext,input: OperationInput<'suggestions'>){return actorTx(ctx,'Student',true,async(tx,actor)=>({items:input.query.q.length<2?[]:(await tx.query(`SELECT x.kind,x.id,x.label FROM app_private.search_suggestions($1,$2) x WHERE (x.kind='course' AND EXISTS(SELECT 1 FROM public.courses c JOIN public.schools s ON s.id=c.school_id JOIN public.campuses a ON a.id=s.campus_id WHERE c.id=x.id AND c.is_active AND s.is_active AND a.is_active)) OR (x.kind='instructor' AND EXISTS(SELECT 1 FROM public.instructors i WHERE i.id=x.id AND i.is_active))`,[input.query.q,actor.id])).rows}));},
};
async function searchIn(tx: import('pg').PoolClient,actor: string,q: OperationInput<'search'>['query']){
  const filters=[q.school_id??null,q.programme_id??null,q.course_id??null,q.instructor_id??null,q.type_id??null,q.term_id??null,q.format??null];
  let ids: {resource_id:string;score:number}[],hasMore: boolean;
  if(q.q){
    const args=[q.q,actor,...filters,q.sort,q.page];
    ids=(await tx.query('SELECT resource_id,score FROM app_private.search_resources($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)',args)).rows;
    hasMore=!!(await tx.query('SELECT 1 FROM app_private.search_resources($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) LIMIT 1',[...args.slice(0,-1),q.page+1])).rows.length;
  }else{
    const rows=(await tx.query(`SELECT r.id AS resource_id,
     least((SELECT count(*) FROM public.helpful_votes WHERE resource_id=r.id),50)*0.002+CASE WHEN r.published_at>=now()-interval '1 year' THEN 0.02 ELSE 0 END+CASE WHEN EXISTS(SELECT 1 FROM public.profiles p JOIN public.programme_courses pc ON pc.programme_id=p.programme_id WHERE p.id=$1 AND pc.course_id=c.id) THEN 0.05 ELSE 0 END AS score,
     (SELECT count(*) FROM public.helpful_votes WHERE resource_id=r.id) AS helpful,r.published_at
     FROM public.resources r JOIN public.course_offerings o ON o.id=r.offering_id JOIN public.courses c ON c.id=o.course_id
     WHERE r.status='published' AND ($2::uuid IS NULL OR c.school_id=$2) AND ($3::uuid IS NULL OR EXISTS(SELECT 1 FROM public.programme_courses WHERE course_id=c.id AND programme_id=$3)) AND ($4::uuid IS NULL OR c.id=$4) AND ($5::uuid IS NULL OR o.instructor_id=$5) AND ($6::uuid IS NULL OR r.resource_type_id=$6) AND ($7::uuid IS NULL OR o.term_id=$7) AND ($8::text IS NULL OR EXISTS(SELECT 1 FROM public.resource_files f WHERE f.revision_id=r.current_revision_id AND f.detected_format=$8 AND f.storage_state='clean' AND f.check_status='passed'))
     ORDER BY CASE WHEN $9='newest' THEN r.published_at END DESC NULLS LAST,CASE WHEN $9='helpful' THEN (SELECT count(*) FROM public.helpful_votes WHERE resource_id=r.id) END DESC NULLS LAST,score DESC,r.published_at DESC,r.id LIMIT 21 OFFSET $10`,[actor,...filters,q.sort,(q.page-1)*20])).rows;
    hasMore=rows.length>20;ids=rows.slice(0,20).map(r=>({resource_id:r.resource_id,score:Number(r.score)}));
  }
  const items=[];
  if(ids.length){
    const rows=(await tx.query(`SELECT ${resourceFields},
     ARRAY(SELECT DISTINCT f.detected_format FROM public.resource_files f WHERE f.revision_id=v.id AND f.check_status='passed' AND f.storage_state='clean' ORDER BY f.detected_format) AS file_formats,
     (SELECT count(*)::int FROM public.resource_files WHERE revision_id=v.id AND check_status='passed' AND storage_state='clean') AS file_count,
     (SELECT coalesce(sum(byte_size),0)::float8 FROM public.resource_files WHERE revision_id=v.id AND check_status='passed' AND storage_state='clean') AS total_bytes,
     ARRAY(SELECT t.name FROM public.resource_tags rt JOIN public.tags t ON t.id=rt.tag_id WHERE rt.resource_id=r.id ORDER BY t.name) AS tags
     ${resourceJoins} WHERE r.id=ANY($2::uuid[]) AND r.status='published'`,[actor,ids.map(r=>r.resource_id)])).rows;
    const byId=new Map(rows.map(r=>[r.id,r]));for(const match of ids){const r=byId.get(match.resource_id);if(r)items.push({...r,score:match.score});}
  }
  return listResponse(omitNulls(items),q.page,20,undefined,hasMore);
}
