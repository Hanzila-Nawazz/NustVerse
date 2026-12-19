import 'server-only';
import { Pool, type PoolClient, type QueryResult } from 'pg';
import { getConfig } from './config';
export interface Querier { query(text: string, values?: unknown[]): Promise<QueryResult> }
const state = globalThis as typeof globalThis & { nustversePool?: Pool };
export function getPool(): Pool {
  if (!state.nustversePool) {
    const c = getConfig();
    const url = new URL(c.DATABASE_URL);
    // pg connection-string ssl parameters otherwise override the explicit verified TLS object.
    for (const key of ['sslmode', 'sslcert', 'sslkey', 'sslrootcert']) url.searchParams.delete(key);
    state.nustversePool = new Pool({ connectionString: url.toString(), max: c.DB_MAX_CONNS, idleTimeoutMillis: 30000, connectionTimeoutMillis: 5000, statement_timeout: c.DB_STATEMENT_TIMEOUT, query_timeout: c.DB_STATEMENT_TIMEOUT + 1000, ssl: c.DB_REQUIRE_TLS ? { rejectUnauthorized: true, ...(c.DB_CA_CERT ? { ca: c.DB_CA_CERT } : {}) } : false });
    state.nustversePool.on('error', () => console.error(JSON.stringify({ event: 'db_pool_error' })));
  }
  return state.nustversePool;
}
/** True while requests queue for a connection: the database answers, this copy is only busy. */
export function poolBusy(): boolean {
  const pool = state.nustversePool;
  return !!pool && pool.waitingCount > 0 && pool.totalCount > 0;
}
export async function withTx<T>(fn: (tx: PoolClient) => Promise<T>, options: { readOnly?: boolean; repeatableRead?: boolean; signal?: AbortSignal } = {}): Promise<T> {
  options.signal?.throwIfAborted();
  const tx = await getPool().connect();
  let discard = false;
  try {
    // One message for both statements. The database is about 120 ms away, so every extra round trip holds a connection longer.
    const begin = options.readOnly ? 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY' : options.repeatableRead ? 'BEGIN ISOLATION LEVEL REPEATABLE READ' : 'BEGIN';
    await tx.query(`${begin}; SET LOCAL statement_timeout = ${Math.trunc(Number(getConfig().DB_STATEMENT_TIMEOUT))}`);
    const result = await fn(tx);
    options.signal?.throwIfAborted();
    await tx.query('COMMIT');
    return result;
  } catch (e) { try { await tx.query('ROLLBACK'); } catch { discard = true; /* Keep the original failure and discard the broken connection. */ } throw e; }
  finally { tx.release(discard); }
}
export async function closePool(): Promise<void> { const p = state.nustversePool; delete state.nustversePool; await p?.end(); }
