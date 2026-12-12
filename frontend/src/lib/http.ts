import type { NextRequest } from 'next/server';
import { after } from 'next/server';
import { randomUUID, createHash, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import * as auth from './auth';
import * as db from './db';
import * as supabase from './supabase';
import * as redis from './redis';
import { getConfig, type Config } from './config';
import { AppError, AzurePolicyError, errorResponse, toAppError } from './errors';
import type { OperationSchema } from './validation';
import { getSettings, settingDefaults, type Settings } from './settings';
import { endpoints } from './endpoint-manifest';
export type RouteContext = { params: Promise<Record<string, string>> };
export interface Dependencies {
  db: db.Querier;
  withTx: typeof db.withTx;
  authenticate: typeof auth.authenticate;
  rateLimit: typeof redis.enforceRateLimit;
  invalidateActor: typeof redis.invalidateActor;
  auth: typeof supabase;
  afterResponse: (work: () => Promise<void>) => void;
  config: () => Config;
  settings?: typeof getSettings;
}
export const dependencies: Dependencies = { db: { query: (text, values) => db.getPool().query(text, values) }, withTx: db.withTx, authenticate: auth.authenticate, rateLimit: redis.enforceRateLimit, invalidateActor: redis.invalidateActor, auth: supabase, afterResponse: after, config: getConfig, settings: getSettings };
export type RequestContext = { requestId: string; actor?: auth.Actor; signal: AbortSignal; deps: Dependencies; accessToken?: string; settings?: Settings };
export function jsonResponse(value: unknown, status: number, requestId: string): Response {
  const headers = { 'X-Request-ID': requestId, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
  return status === 204 ? new Response(null, { status, headers }) : Response.json(value, { status, headers });
}
export function methodNotAllowed(allowed: string[]): Response {
  const response = errorResponse(new AppError(405, 'method_not_allowed'), randomUUID());
  response.headers.set('Allow', [...allowed, 'OPTIONS'].join(', '));
  return response;
}
function parse<T>(schema: z.ZodType<T>, value: unknown, status: number): T {
  const result = schema.safeParse(value);
  if (!result.success) throw new AppError(status, status === 422 ? 'validation_error' : 'bad_request', Object.fromEntries(result.error.issues.map(i => [i.path.join('.') || 'input', 'invalid'])));
  return result.data;
}
async function readBody(request: Request, limit: number, signal: AbortSignal): Promise<string> {
  const length = request.headers.get('content-length');
  if (length && (!/^\d+$/.test(length) || Number(length) > limit)) throw new AppError(Number(length) > limit ? 413 : 400, Number(length) > limit ? 'payload_too_large' : 'bad_request');
  if (!request.body) return '';
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = []; let size = 0;
  const abort = () => { void reader.cancel().catch(() => {}); };
  signal.addEventListener('abort', abort, { once: true });
  try {
    while (true) {
      signal.throwIfAborted();
      const { done, value } = await reader.read(); if (done) break;
      size += value.length;
      if (size > limit) { await reader.cancel(); throw new AppError(413, 'payload_too_large'); }
      chunks.push(value);
    }
    signal.throwIfAborted();
    try { return new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)); } catch { throw new AppError(400, 'malformed_json'); }
  } finally { signal.removeEventListener('abort', abort); reader.releaseLock(); }
}
export function rateIdentity(request: Request, c: Config): string {
  const supplied = request.headers.get('x-nustverse-proxy-secret') ?? '';
  if (c.TRUSTED_PROXY_SECRET) {
    const a = Buffer.from(supplied), b = Buffer.from(c.TRUSTED_PROXY_SECRET);
    if (a.length === b.length && timingSafeEqual(a,b)) {
      const ip = request.headers.get('x-real-ip');
      if (ip && /^[a-fA-F0-9:.]{2,64}$/.test(ip)) return createHash('sha256').update(ip).digest('hex');
    }
  }
  // Conservative shared bucket until ingress is authenticated. Forwarded headers alone are untrusted.
  return 'direct';
}
export function apiRoute<S extends OperationSchema>(operationId: string, guard: auth.Guard, schema: S, operation: (ctx: RequestContext, input: { params: z.output<S['params']>; query: z.output<S['query']>; body: z.output<S['body']> }) => Promise<unknown>, deps = dependencies) {
  return async (request: NextRequest, route: RouteContext): Promise<Response> => {
    const start = Date.now();
    const incoming = request.headers.get('x-request-id') ?? '';
    const requestId = /^[a-zA-Z0-9_-]{8,64}$/.test(incoming) ? incoming : randomUUID();
    let status = 500;
    let origin: string | null = null;
    let config: Config | undefined;
    try {
      // Process health/spec do not demand secrets or connect to dependencies.
      const processOnly = ['healthz', 'openapi', 'swagger'].includes(operationId);
      config = processOnly ? undefined : deps.config();
      origin = request.headers.get('origin');
      const cors = config?.CORS_ALLOWED_ORIGINS ?? (process.env.CORS_ALLOWED_ORIGINS ?? '').split(',').map(s => s.trim());
      if (origin && !cors.includes(origin)) throw new AppError(403, 'forbidden');
      if (['Hook', 'Internal'].includes(guard) && !config?.API_PRIVATE_ROUTES_ENABLED) throw new AppError(404, 'not_found');
      const controller = new AbortController();
      const signal = AbortSignal.any([request.signal, controller.signal]);
      const timer = setTimeout(() => controller.abort(new DOMException('Request deadline', 'TimeoutError')), config?.API_REQUEST_TIMEOUT ?? 15000);
      try {
        const ctx: RequestContext = { requestId, deps, signal };
        if (!['Public', 'Hook', 'Internal'].includes(guard)) {
          ctx.accessToken = request.headers.get('authorization')?.slice(7);
          try { ctx.actor = await deps.authenticate(request); }
          catch (error) {
            if (error instanceof AzurePolicyError && ctx.accessToken) {
              await deps.auth.logout(ctx.accessToken).catch(() => {});
            }
            throw error;
          }
          await auth.authorize(ctx.actor, guard);
          auth.customRoleCheck(ctx.actor, guard, request.method, request.nextUrl.pathname, operationId);
        }
        if (!processOnly && guard !== 'Internal') {
          const settings = ctx.settings = deps.settings ? await deps.settings() : settingDefaults;
          const signing = ['downloadURL', 'moderationPreview', 'createAvatarUploadURL', 'setAvatar'].includes(operationId);
          const search = operationId === 'search' || operationId === 'suggestions';
          const authPath = request.nextUrl.pathname.startsWith('/api/v1/auth/') && operationId !== 'allowedDomains';
          const role = ctx.actor?.roles.includes('administrator') ? 'administrator'
            : ctx.actor?.roles.includes('moderator') ? 'moderator' : 'student';
          const bucket = ctx.actor ? role : authPath ? 'auth' : 'public';
          const identity = ctx.actor?.id ?? rateIdentity(request, config!);
          await deps.rateLimit(`${bucket}:${identity}`, settings[`rate.${bucket}`], 60);
          if (ctx.actor && authPath) {
            await deps.rateLimit(`auth:${rateIdentity(request, config!)}`, settings['rate.auth'], 60);
          }
          if (signing || search) {
            const category = signing ? 'signing' : 'search';
            await deps.rateLimit(`${category}:${identity}`, settings[`rate.${category}`], 60);
          }
        }
        const params = parse(schema.params, (await route.params) ?? {}, 400);
        const query: Record<string, string> = Object.create(null);
        for (const [key, value] of request.nextUrl.searchParams) { if (Object.hasOwn(query, key)) throw new AppError(400, 'bad_request'); query[key] = value; }
        const parsedQuery = parse(schema.query, query, 400);
        if (ctx.settings && typeof parsedQuery === 'object' && parsedQuery !== null && 'page' in parsedQuery) {
          const { settings } = ctx;
          if (Number(parsedQuery.page) > settings['pagination.max_page']) throw new AppError(400, 'bad_request');
          if ('per_page' in parsedQuery) {
            const maxSize = settings['pagination.max_size'];
            if (query.per_page === undefined) parsedQuery.per_page = Math.min(settings['pagination.default'], maxSize);
            else if (Number(parsedQuery.per_page) > maxSize) throw new AppError(400, 'bad_request');
          }
        }
        const raw = await readBody(request, config?.API_JSON_MAX_BYTES ?? 65536, signal);
        if (raw && request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') throw new AppError(415, 'unsupported_media_type');
        let body: unknown;
        if (guard === 'Hook') body = deps.auth.verifyAuthHook(raw, request.headers);
        else if (raw) { try { body = JSON.parse(raw); } catch { throw new AppError(400, 'malformed_json'); } }
        const input = { params, query: parsedQuery, body: parse(schema.body, body, 422) };
        if(operationId==='submitResource') {
          const key=request.headers.get('idempotency-key');
          if(key!==null && key!==(input.body as {idempotency_key:string}).idempotency_key)throw new AppError(409,'idempotency_conflict');
        }
        signal.throwIfAborted();
        const result = await operation(ctx, input as { params: z.output<S['params']>; query: z.output<S['query']>; body: z.output<S['body']> });
        const endpoint = endpoints.find(e => e.operationId === operationId);
        if (!endpoint) throw new Error('Unregistered operation');
        let response: Response;
        if (result instanceof Response) { response = result; }
        else {
          // Project JSON-compatible dates before validating the public projection.
          const wire = result === undefined ? undefined : JSON.parse(JSON.stringify(result));
          const validated = schema.responses[endpoint.status].safeParse(wire);
          if (!validated.success) throw new AppError(500, 'internal_error');
          response = jsonResponse(validated.data, endpoint.status, requestId);
        }
        response.headers.set('X-Request-ID', requestId);
        response.headers.set('X-Content-Type-Options', 'nosniff');
        response.headers.set('Cache-Control', 'no-store');
        if (origin) { response.headers.set('Access-Control-Allow-Origin', origin); response.headers.append('Vary', 'Origin'); }
        status = response.status;
        return response;
      } finally { clearTimeout(timer); }
    } catch (error) {
      const e = toAppError(error, operationId);
      status = e.status;
      if (guard === 'Hook') {
        // GoTrue reads intentional policy denials from a successful transport response.
        status = e.code === 'email_domain_not_allowed' ? 200 : e.status;
        return jsonResponse({ error: { http_code: e.status, message: e.status >= 500 ? 'Service unavailable' : 'Request rejected' } }, status, requestId);
      }
      const response = errorResponse(e, requestId);
      if (origin && config?.CORS_ALLOWED_ORIGINS.includes(origin)) { response.headers.set('Access-Control-Allow-Origin', origin); response.headers.set('Vary', 'Origin'); }
      return response;
    } finally {
      console.info(JSON.stringify({ operationId, path: endpoints.find(e => e.operationId === operationId)?.path, method: request.method, status, duration_ms: Date.now() - start, request_id: requestId }));
    }
  };
}
