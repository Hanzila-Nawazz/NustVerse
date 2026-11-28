import 'server-only';
import type { PoolClient } from 'pg';
import { authorize, loadActor, type Actor, type Guard } from '../auth';
import type { RequestContext } from '../http';
import { AppError } from '../errors';
import { listResponse } from '../pagination';
export async function actorTx<T>(ctx: RequestContext, guard: Guard, readOnly: boolean, fn: (tx: PoolClient, actor: Actor) => Promise<T>): Promise<T> {
  if (!ctx.actor) throw new AppError(401, 'unauthorized');
  return ctx.deps.withTx(async tx => {
    if (!readOnly) {
      // Serialize first profile creation and subsequent account writes for the same verified subject.
      await tx.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [ctx.actor!.id]);
      await tx.query('SELECT id FROM public.profiles WHERE id=$1 FOR UPDATE', [ctx.actor!.id]);
    }
    const actor = await loadActor(tx, ctx.actor!.id);
    await authorize(actor, guard);
    return fn(tx, actor);
  }, { readOnly, signal: ctx.signal });
}
export function omitNulls<T>(value: T): T {
  return JSON.parse(JSON.stringify(value, (_key, v) => v === null ? undefined : v));
}
export async function listRows<T>(tx: PoolClient, sql: string, values: unknown[], query: { page: number; per_page: number }) {
  const rows = (await tx.query(sql + ` LIMIT $${values.length + 1} OFFSET $${values.length + 2}`, [...values, query.per_page + 1, (query.page - 1) * query.per_page])).rows as T[];
  return listResponse(omitNulls(rows.slice(0, query.per_page)), query.page, query.per_page, undefined, rows.length > query.per_page);
}
