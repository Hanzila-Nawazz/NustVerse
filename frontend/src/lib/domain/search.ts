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
    if(ctx.settings?.['search.log_empty'] ?? false){
      return ctx.deps.withTx(async tx=>{
        const {loadActor,authorize}=await import('../auth');const actor=await loadActor(tx,ctx.actor!.id);await authorize(actor,'Student');
        const output=await searchIn(tx,actor.id,q);if(q.q&&!output.items.length)await tx.query('INSERT INTO public.search_no_results(query) VALUES($1)',[q.q]);return output;
      },{signal:ctx.signal,repeatableRead:true});
    }
    return actorTx(ctx,'Student',true,(tx,actor)=>searchIn(tx,actor.id,q));
  },
  async suggestions(ctx: RequestContext,input: OperationInput<'suggestions'>){return actorTx(ctx,'Student',true,async(tx,actor)=>({items:(await tx.query(`SELECT x.kind,x.id,x.label FROM app_private.search_suggestions($1,$2) x WHERE (x.kind='course' AND EXISTS(SELECT 1 FROM public.courses c JOIN public.schools s ON s.id=c.school_id JOIN public.campuses a ON a.id=s.campus_id WHERE c.id=x.id AND c.is_active AND s.is_active AND a.is_active)) OR (x.kind='instructor' AND EXISTS(SELECT 1 FROM public.instructors i WHERE i.id=x.id AND i.is_active))`,[input.query.q,actor.id])).rows}));},
};
async function searchIn(tx: import('pg').PoolClient,actor: string,q: OperationInput<'search'>['query']){
  const filters=[q.school_id??null,q.programme_id??null,q.course_id??null,q.instructor_id??null,q.type_id??null,q.term_id??null,q.format??null];
  const size = (await tx.query("SELECT app_private.setting('search.page_size')::integer AS size")).rows[0].size;
  const args=[q.q ?? '',actor,...filters,q.sort,q.page];
  const ranked='FROM app_private.search_resources($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)';
  const ids=(await tx.query<{resource_id:string;score:number;match_total:string|number}>(`SELECT resource_id,score,match_total ${ranked}`,args)).rows;
  // Every row carries the full match count (window count before LIMIT). A page past the
  // end has no rows, so it reports no total and no further pages.
  const total=ids.length?Number(ids[0].match_total):undefined;
  const hasMore=total!==undefined&&q.page*size<total;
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
  return listResponse(omitNulls(items),q.page,size,total,hasMore);
}
