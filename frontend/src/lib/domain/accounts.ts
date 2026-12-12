import 'server-only';
import type { PoolClient } from 'pg';
import type { RequestContext } from '../http';
import type { OperationInput } from '../validation';
import { AppError } from '../errors';
import { actorTx,audit,listRows,omitNulls } from './context';
import { suspendAccount } from './admin';

const requestFields=`q.id,q.user_id,p.display_name AS user_name,q.requested_by,m.display_name AS requester_name,q.reason,q.held_uploads,q.report_count,q.status,q.reviewed_by,v.display_name AS reviewer_name,q.review_reason,q.reviewed_at,q.created_at`;
const requestFrom=`FROM public.suspension_requests q JOIN public.profiles p ON p.id=q.user_id JOIN public.profiles m ON m.id=q.requested_by LEFT JOIN public.profiles v ON v.id=q.reviewed_by`;
const requestRow=async(tx: PoolClient,id: string)=>omitNulls((await tx.query(`SELECT ${requestFields} ${requestFrom} WHERE q.id=$1`,[id])).rows[0]);
// Resources that count against account f and that the reviewer ($1, administrator when $2) may open.
const evidence=`FROM app_private.account_flag_evidence(f.user_id) e JOIN public.resources r ON r.id=e.resource_id JOIN public.course_offerings o ON o.id=r.offering_id WHERE $2 OR app_private.can_moderate_course($1,o.course_id)`;

export const operations = {
  async flaggedAccounts(ctx: RequestContext,input: OperationInput<'flaggedAccounts'>){
    return actorTx(ctx,'Reviewer',true,(tx,actor)=>listRows(tx,`SELECT p.id,p.display_name,g.name AS programme_name,p.admission_year,f.held_uploads,f.report_count,f.last_flagged_at,
      app_private.setting('accounts.held_upload_limit')::integer AS held_upload_limit,app_private.setting('accounts.report_limit')::integer AS report_limit,app_private.setting('accounts.flag_days')::integer AS flag_days,
      EXISTS(SELECT 1 FROM public.suspension_requests WHERE user_id=p.id AND status='pending') AS has_pending_request,
      (SELECT json_agg(json_build_object('id',r.id,'title',r.title,'status',r.status,'held',e.held,'report_count',cardinality(e.reporters)) ORDER BY e.last_at DESC,r.id) ${evidence}) AS resources
      FROM app_private.flagged_accounts() f JOIN public.profiles p ON p.id=f.user_id LEFT JOIN public.programmes g ON g.id=p.programme_id
      WHERE p.id<>$1 AND EXISTS(SELECT 1 ${evidence}) ORDER BY has_pending_request,f.last_flagged_at DESC,p.id`,[actor.id,actor.roles.includes('administrator')],input.query));
  },
  async requestSuspension(ctx: RequestContext,input: OperationInput<'requestSuspension'>){
    return actorTx(ctx,'Reviewer',false,async(tx,actor)=>{
      // The lock makes a second request wait, so it finds the first one instead of failing on the index.
      await tx.query('SELECT id FROM public.profiles WHERE id=$1 FOR UPDATE',[input.params.id]);
      const flag=(await tx.query(`SELECT f.held_uploads,f.report_count FROM app_private.flagged_accounts($3) f WHERE f.user_id<>$1 AND EXISTS(SELECT 1 ${evidence})`,[actor.id,actor.roles.includes('administrator'),input.params.id])).rows[0];
      if(!flag)throw new AppError(404,'not_found');
      if((await tx.query("SELECT 1 FROM public.suspension_requests WHERE user_id=$1 AND status='pending'",[input.params.id])).rows.length)throw new AppError(409,'conflict');
      const {id}=(await tx.query('INSERT INTO public.suspension_requests(user_id,requested_by,reason,held_uploads,report_count) VALUES($1,$2,$3,$4,$5) RETURNING id',[input.params.id,actor.id,input.body.reason,flag.held_uploads,flag.report_count])).rows[0];
      await audit(tx,actor.id,'user',input.params.id,'suspension_requested',input.body.reason);
      return requestRow(tx,id);
    });
  },
  async listSuspensionRequests(ctx: RequestContext,input: OperationInput<'listSuspensionRequests'>){
    return actorTx(ctx,'Admin',true,tx=>listRows(tx,`SELECT ${requestFields} ${requestFrom} WHERE ($1::text IS NULL OR q.status=$1) ORDER BY q.status<>'pending',CASE WHEN q.status='pending' THEN q.created_at END,q.reviewed_at DESC,q.id`,[input.query.status??null],input.query));
  },
  async reviewSuspension(ctx: RequestContext,input: OperationInput<'reviewSuspension'>){
    const result=await actorTx(ctx,'Admin',false,async(tx,actor)=>{
      const request=(await tx.query('SELECT user_id,status FROM public.suspension_requests WHERE id=$1 FOR UPDATE',[input.params.id])).rows[0];
      if(!request)throw new AppError(404,'not_found');
      if(request.user_id===actor.id)throw new AppError(403,'forbidden');
      if(request.status!=='pending')throw new AppError(409,'invalid_state');
      if(input.body.approve)await suspendAccount(tx,actor.id,request.user_id,input.body.reason);
      else{
        await tx.query("UPDATE public.suspension_requests SET status='rejected',reviewed_by=$2,review_reason=$3,reviewed_at=now() WHERE id=$1",[input.params.id,actor.id,input.body.reason]);
        await audit(tx,actor.id,'user',request.user_id,'suspension_rejected',input.body.reason);
      }
      return requestRow(tx,input.params.id);
    });
    if(input.body.approve)await ctx.deps.invalidateActor(result.user_id).catch(()=>{});
    return result;
  },
};
