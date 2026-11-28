import 'server-only';
import type { RequestContext } from '../http';
import type { OperationInput } from '../validation';
import type { SupportRequest } from '../contracts';
import { actorTx, listRows, omitNulls } from './context';
const fields = 'id,user_id,category,requested_year,requested_school_id,reason,status,reviewed_by,review_reason,reviewed_at,created_at';
export const operations = {
  async createSupport(ctx: RequestContext, input: OperationInput<'createSupport'>) {
    return actorTx(ctx, 'Appeal', false, async (tx, actor) => {
      const b = input.body;
      const { rows } = await tx.query(`INSERT INTO public.support_requests(user_id,category,requested_year,requested_school_id,reason) VALUES($1,$2,$3,$4,$5) RETURNING ${fields}`, [actor.id,b.category,b.requested_year ?? null,b.requested_school_id ?? null,b.reason]);
      return omitNulls(rows[0]) as SupportRequest;
    });
  },
  async listMySupport(ctx: RequestContext, input: OperationInput<'listMySupport'>) {
    return actorTx(ctx, 'Appeal', true, (tx, actor) => listRows<SupportRequest>(tx, `SELECT ${fields} FROM public.support_requests WHERE user_id=$1 ORDER BY created_at DESC,id DESC`, [actor.id], input.query));
  },
};
