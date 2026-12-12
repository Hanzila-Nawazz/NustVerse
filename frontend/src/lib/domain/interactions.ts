import 'server-only';
import type { RequestContext } from '../http';
import type { OperationInput } from '../validation';
import { AppError } from '../errors';
import { actorTx, listRows } from './context';
async function toggle(ctx: RequestContext, id: string, table: 'bookmarks'|'helpful_votes', add: boolean) {
  return actorTx(ctx,'Student',false,async(tx,actor)=>{
    const r=(await tx.query('SELECT status FROM public.resources WHERE id=$1 FOR UPDATE',[id])).rows[0];
    if(add&&r?.status!=='published')throw new AppError(404,'not_found');
    if(add)await tx.query(`INSERT INTO public.${table}(user_id,resource_id) VALUES($1,$2) ON CONFLICT DO NOTHING`,[actor.id,id]);
    else await tx.query(`DELETE FROM public.${table} WHERE user_id=$1 AND resource_id=$2`,[actor.id,id]);
    if(table==='bookmarks')return {resource_id:id,bookmarked:add};
    const count=r?.status==='published'?(await tx.query('SELECT count(*)::int AS count FROM public.helpful_votes WHERE resource_id=$1',[id])).rows[0].count:0;
    return {resource_id:id,has_voted_helpful:add,helpful_count:count};
  });
}
export const operations = {
  async listBookmarks(ctx: RequestContext,input: OperationInput<'listBookmarks'>) {
    return actorTx(ctx,'Student',true,(tx,actor)=>listRows(tx,`SELECT r.id AS resource_id,r.title,c.code AS course_code,c.title AS course_title,t.name AS resource_type_name,v.content_kind,
    (SELECT count(*)::int FROM public.helpful_votes WHERE resource_id=r.id) AS helpful_count,r.published_at,b.created_at AS bookmarked_at
    FROM public.bookmarks b JOIN public.resources r ON r.id=b.resource_id JOIN public.course_offerings o ON o.id=r.offering_id JOIN public.courses c ON c.id=o.course_id JOIN public.resource_types t ON t.id=r.resource_type_id JOIN public.resource_revisions v ON v.id=r.current_revision_id
    WHERE b.user_id=$1 AND r.status='published' ORDER BY b.created_at DESC,r.id`,[actor.id],input.query));
  },
  async addBookmark(ctx: RequestContext,input: OperationInput<'addBookmark'>){return toggle(ctx,input.params.id,'bookmarks',true);},
  async removeBookmark(ctx: RequestContext,input: OperationInput<'removeBookmark'>){return toggle(ctx,input.params.id,'bookmarks',false);},
  async addHelpful(ctx: RequestContext,input: OperationInput<'addHelpful'>){return toggle(ctx,input.params.id,'helpful_votes',true);},
  async removeHelpful(ctx: RequestContext,input: OperationInput<'removeHelpful'>){return toggle(ctx,input.params.id,'helpful_votes',false);},
  async reportResource(ctx: RequestContext,input: OperationInput<'reportResource'>){
    return actorTx(ctx,'Student',false,async(tx,actor)=>{
      const id=input.params.id,r=(await tx.query('SELECT status,uploader_id FROM public.resources WHERE id=$1 FOR UPDATE',[id])).rows[0];
      if(!r||r.status!=='published')throw new AppError(404,'not_found');
      if(r.uploader_id===actor.id)throw new AppError(403,'own_resource');
      if((await tx.query('SELECT 1 FROM public.resource_reports WHERE resource_id=$1 AND user_id=$2',[id,actor.id])).rows.length)throw new AppError(409,'duplicate_report');
      await tx.query('INSERT INTO public.resource_reports(user_id,resource_id,reason) VALUES($1,$2,$3)',[actor.id,id,JSON.stringify(input.body)]);
      const state=(await tx.query('SELECT status FROM public.resources WHERE id=$1',[id])).rows[0];
      return {resource_id:id,reported:true,auto_hidden:state.status==='hidden'};
    });
  },
};
