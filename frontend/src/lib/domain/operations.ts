import 'server-only';
import { randomUUID } from 'node:crypto';
import type { RequestContext } from '../http';
import { getOpenApiDocument, getSwaggerHtml } from '../openapi';
import { getRedis } from '../redis';
import { poolBusy } from '../db';
import { getNats } from '../nats';
import { probeStorage } from '../minio';
export const operations = {
  async healthz() { return {status:'ok' as const}; },
  async readyz(ctx: RequestContext) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        // A full connection queue is not a failure. Failing here would take every busy copy out of service at once.
        Promise.all([poolBusy() ? undefined : ctx.deps.db.query('SELECT 1'),(async () => { const r=getRedis(); if(r.status === 'wait') await r.connect(); return r.ping(); })(),getNats().then(n => n.flush()),probeStorage()]),
        new Promise((_,reject) => { timer=setTimeout(() => reject(new Error('Probe deadline')),2000); }),
      ]);
      return {status:'ready' as const};
    } catch { return Response.json({status:'unready'},{status:503}); }
    finally { clearTimeout(timer); }
  },
  async openapi() { return getOpenApiDocument(); },
  async swagger() {
    const nonce=randomUUID().replaceAll('-','');
    return new Response(await getSwaggerHtml(nonce),{headers:{'Content-Type':'text/html; charset=utf-8','Content-Security-Policy':`default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; img-src data:; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'`}});
  },
};
