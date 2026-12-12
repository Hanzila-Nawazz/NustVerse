import 'server-only';
import type { PoolClient } from 'pg';
import type { RequestContext } from '../http';
import type { OperationInput } from '../validation';
import { AppError } from '../errors';
import { actorTx,listRows,omitNulls } from './context';
async function setFollow(ctx: RequestContext,id: string,following: boolean){
  return actorTx(ctx,'Student',false,async(tx,actor)=>{
    if(following){
      if(!(await tx.query(`SELECT c.id FROM public.courses c JOIN public.schools s ON s.id=c.school_id JOIN public.campuses a ON a.id=s.campus_id WHERE c.id=$1 AND c.is_active AND s.is_active AND a.is_active FOR SHARE OF c,s,a`,[id])).rows.length)throw new AppError(404,'not_found');
      await tx.query('INSERT INTO public.course_follows(user_id,course_id) VALUES($1,$2) ON CONFLICT DO NOTHING',[actor.id,id]);
    }else await tx.query('DELETE FROM public.course_follows WHERE user_id=$1 AND course_id=$2',[actor.id,id]);
    return {course_id:id,following};
  });
}
/** Email settings with every address of the student; email_to is where email goes now. */
async function preferences(tx: PoolClient,id: string){
  const row=(await tx.query('SELECT app_private.notification_email($1) AS email_to,coalesce((SELECT email_enabled FROM public.notification_preferences WHERE user_id=$1),true) AS email_enabled',[id])).rows[0];
  return {user_id:id,email_enabled:row.email_enabled,email_to:row.email_to,addresses:(await tx.query('SELECT email,verified FROM app_private.account_addresses($1)',[id])).rows};
}
export const operations = {
  async notifications(ctx: RequestContext,input: OperationInput<'notifications'>){
    return actorTx(ctx,'Student',true,async(tx,actor)=>{
      const result=await listRows<Record<string,unknown>>(tx,`SELECT n.id,n.event_id,n.kind,e.topic,e.entity_id,n.read_at,n.read_at IS NOT NULL AS is_read,n.created_at,
       CASE WHEN r.status='published' OR r.uploader_id=$1 THEN r.id END AS resource_id,
       CASE WHEN r.status='published' OR r.uploader_id=$1 THEN r.title END AS resource_title,
       CASE WHEN r.status='published' OR r.uploader_id=$1 THEN o.course_id END AS course_id,
       CASE WHEN r.status='published' OR r.uploader_id=$1 THEN c.code END AS course_code,
       CASE WHEN r.status='published' OR r.uploader_id=$1 THEN c.title END AS course_title,
       CASE WHEN r.status='published' OR r.uploader_id=$1 THEN jsonb_build_object('status',r.status)
         WHEN sr.id IS NOT NULL THEN jsonb_build_object('status',sr.status,'request',sr.category)
         WHEN cr.id IS NOT NULL THEN jsonb_build_object('status',cr.status,'request',cr.kind,'name',cr.proposed_name) ELSE jsonb_build_object('unavailable',true) END AS payload
       FROM public.notifications n JOIN public.event_outbox e ON e.id=n.event_id LEFT JOIN public.resources r ON r.id=e.entity_id AND e.topic='resource.status_changed' LEFT JOIN public.course_offerings o ON o.id=r.offering_id LEFT JOIN public.courses c ON c.id=o.course_id
       LEFT JOIN public.support_requests sr ON sr.id=e.entity_id AND e.topic='support_request.decided' AND sr.user_id=$1
       LEFT JOIN public.catalogue_requests cr ON cr.id=e.entity_id AND e.topic='catalogue_request.decided' AND cr.requester_id=$1
       WHERE n.user_id=$1 AND (NOT $2 OR n.read_at IS NULL) ORDER BY n.created_at DESC,n.id DESC`,[actor.id,input.query.unread_only??false],input.query);
      return omitNulls(result);
    });
  },
  async unreadCount(ctx: RequestContext){return actorTx(ctx,'Student',true,async(tx,actor)=>(await tx.query('SELECT count(*)::int AS unread_count FROM public.notifications WHERE user_id=$1 AND read_at IS NULL',[actor.id])).rows[0]);},
  async readNotification(ctx: RequestContext,input: OperationInput<'readNotification'>){return actorTx(ctx,'Student',false,async(tx,actor)=>{const row=(await tx.query('UPDATE public.notifications SET read_at=coalesce(read_at,now()) WHERE id=$1 AND user_id=$2 RETURNING id,read_at',[input.params.id,actor.id])).rows[0];if(!row)throw new AppError(404,'not_found');return row;});},
  async readAllNotifications(ctx: RequestContext){return actorTx(ctx,'Student',false,async(tx,actor)=>({marked_count:(await tx.query('UPDATE public.notifications SET read_at=now() WHERE user_id=$1 AND read_at IS NULL',[actor.id])).rowCount??0}));},
  async getPreferences(ctx: RequestContext){return actorTx(ctx,'Student',true,(tx,actor)=>preferences(tx,actor.id));},
  async putPreferences(ctx: RequestContext,input: OperationInput<'putPreferences'>){
    return actorTx(ctx,'Student',false,async(tx,actor)=>{
      const {email_enabled,email_to}=input.body;
      if(email_to!==undefined&&!(await tx.query('SELECT 1 FROM app_private.account_addresses($1) WHERE email=$2 AND verified',[actor.id,email_to.toLowerCase()])).rows.length)throw new AppError(422,'validation_error');
      await tx.query('INSERT INTO public.notification_preferences(user_id,email_enabled,email_to) VALUES($1,$2,$3) ON CONFLICT(user_id) DO UPDATE SET email_enabled=excluded.email_enabled,email_to=coalesce(excluded.email_to,notification_preferences.email_to)',[actor.id,email_enabled,email_to?.toLowerCase()??null]);
      return preferences(tx,actor.id);
    });
  },
  async listFollows(ctx: RequestContext,input: OperationInput<'listFollows'>){return actorTx(ctx,'Student',true,(tx,actor)=>listRows(tx,`SELECT f.course_id,c.code AS course_code,c.title AS course_title,c.school_id,s.abbreviation AS school_abbreviation,f.created_at AS followed_at FROM public.course_follows f JOIN public.courses c ON c.id=f.course_id JOIN public.schools s ON s.id=c.school_id WHERE f.user_id=$1 ORDER BY f.created_at DESC,f.course_id`,[actor.id],input.query));},
  async follow(ctx: RequestContext,input: OperationInput<'follow'>){return setFollow(ctx,input.params.id,true);},
  async unfollow(ctx: RequestContext,input: OperationInput<'unfollow'>){return setFollow(ctx,input.params.id,false);},
};
