import 'server-only';
import type { RequestContext } from '../http';
import type { OperationInput } from '../validation';
import type { ContributionSummary } from '../contracts';
import { actorTx, listRows } from './context';
export const operations = {
  async listUserResources(ctx: RequestContext, input: OperationInput<'listUserResources'>) {
    return actorTx(ctx, 'Student', true, tx => listRows<ContributionSummary>(tx, `SELECT r.id,r.title,r.status,r.updated_at,r.published_at,c.code AS course_code,c.title AS course_title,t.name AS resource_type_name
      FROM public.resources r JOIN public.course_offerings o ON o.id=r.offering_id JOIN public.courses c ON c.id=o.course_id
      JOIN public.resource_types t ON t.id=r.resource_type_id WHERE r.uploader_id=$1 AND r.status='published' ORDER BY r.published_at DESC,r.id DESC`, [input.params.id], input.query));
  },
};
