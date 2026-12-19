import { isDeepStrictEqual } from 'node:util';
import 'server-only';
import type { PoolClient } from 'pg';
import { authorize, loadActor, type Actor, type Guard } from '../auth';
import type { RequestContext } from '../http';
import { AppError } from '../errors';
import { listResponse } from '../pagination';
export async function actorTx<T>(ctx: RequestContext, guard: Guard, readOnly: boolean, fn: (tx: PoolClient, actor: Actor) => Promise<T>, academicWrite = false): Promise<T> {
  if (!ctx.actor) throw new AppError(401, 'unauthorized');
  return ctx.deps.withTx(async tx => {
    if (!readOnly) {
      if (guard === 'Admin') await tx.query("SELECT pg_advisory_xact_lock(hashtextextended('nustverse:admin-writes',0))");
      if (academicWrite) await tx.query('SELECT pg_advisory_xact_lock(689731247)');
      // Serialize first profile creation and subsequent account writes for the same verified subject.
      await tx.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [ctx.actor!.id]);
      await tx.query('SELECT id FROM public.profiles WHERE id=$1 FOR UPDATE', [ctx.actor!.id]);
    }
    // authenticate() read this actor from the database at the start of the same request. Reads use that answer;
    // writes check again under the lock above.
    const actor = readOnly ? ctx.actor! : await loadActor(tx, ctx.actor!.id);
    await authorize(actor, guard);
    return fn(tx, actor);
  }, { readOnly, signal: ctx.signal });
}
/**
 * Refuses a save when the entry changed after the administrator opened it. `expected` holds the values they saw.
 * Admin writes run one at a time (see actorTx), so nothing can change between this check and the update.
 */
export function assertUnchanged(expected: Record<string, unknown> | undefined, current: Record<string, unknown>): void {
  if (!expected) return;
  const plain = (value: unknown) => value === undefined || value === '' ? null : value;
  for (const [field, value] of Object.entries(expected)) {
    if (!Object.hasOwn(current, field)) throw new AppError(422, 'validation_error');
    if (!isDeepStrictEqual(plain(value), plain(current[field]))) throw new AppError(409, 'stale_edit');
  }
}
export function omitNulls<T>(value: T): T {
  return JSON.parse(JSON.stringify(value, (_key, v) => v === null ? undefined : v));
}
export async function listRows<T>(tx: PoolClient, sql: string, values: unknown[], query: { page: number; per_page: number }) {
  const rows = (await tx.query(sql + ` LIMIT $${values.length + 1} OFFSET $${values.length + 2}`, [...values, query.per_page + 1, (query.page - 1) * query.per_page])).rows as T[];
  return listResponse(omitNulls(rows.slice(0, query.per_page)), query.page, query.per_page, undefined, rows.length > query.per_page);
}

export async function audit(tx: PoolClient, actorId: string, entity: string, id: string, action: string, reason?: string, details: Record<string,unknown> = {}) {
  await tx.query('INSERT INTO public.audit_log(actor_id,entity_type,entity_id,action,reason,details) VALUES($1,$2,$3,$4,$5,$6)',[actorId,entity,id,action,reason??null,JSON.stringify(details)]);
}
// Audit consumers receive only fields intentionally written for the API, never arbitrary worker details.
export const safeAuditDetails = `jsonb_strip_nulls(jsonb_build_object('setting_key',a.details->'setting_key','previous_value',a.details->'previous_value','value',a.details->'value','previous_status',a.details->'previous_status','role_code',a.details->'role_code','file_id',a.details->'file_id','source_offering_id',a.details->'source_offering_id','target_offering_id',a.details->'target_offering_id','requested_school_id',a.details->'requested_school_id','school_override_granted',a.details->'school_override_granted'))`;
export const auditFields = `a.id,a.actor_id,p.display_name AS actor_name,a.entity_type,a.entity_id,a.action,a.reason,${safeAuditDetails} AS details,a.created_at`;
