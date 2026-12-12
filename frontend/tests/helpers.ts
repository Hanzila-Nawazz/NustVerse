import { vi } from 'vitest';
import type { PoolClient, QueryResult, QueryResultRow } from 'pg';
import type { Actor } from '@/lib/auth';
import type { Dependencies, RequestContext } from '@/lib/http';
import type { Config } from '@/lib/config';
import * as authClient from '@/lib/supabase';
export const id = '11111111-1111-4111-8111-111111111111';
export const otherId = '22222222-2222-4222-8222-222222222222';
export const time = '2026-11-29T00:00:00.000Z';
export const actor: Actor = {id,emailVerified:true,complete:true,hasProfile:true,suspended:false,roles:['student'],scopes:[]};
export const env = {
  APP_ENV:'local', DATABASE_URL:'postgresql://api_test:synthetic@127.0.0.1:5432/test', SUPABASE_URL:'http://127.0.0.1:54321', SUPABASE_ANON_KEY:'synthetic-anon', SUPABASE_JWT_ISSUER:'http://127.0.0.1:54321/auth/v1', SUPABASE_JWT_SECRET:'synthetic-local-secret-at-least-32-characters', SUPABASE_AUTH_HOOK_SECRET:'whsec_c3ludGhldGljLWhvb2stc2VjcmV0', AUTH_CONFIRM_REDIRECT_URL:'http://127.0.0.1:3001/verify', REDIS_URL:'redis://127.0.0.1:6379', NATS_URL:'nats://127.0.0.1:4222', STORAGE_ENDPOINT:'127.0.0.1:9000', STORAGE_PUBLIC_ENDPOINT:'http://127.0.0.1:9000', STORAGE_ACCESS_KEY:'synthetic-access', STORAGE_SECRET_KEY:'synthetic-storage-secret', CORS_ALLOWED_ORIGINS:'http://127.0.0.1:3001',
};
export function config(): Config {
  return { ...env, DB_REQUIRE_TLS:false, DB_MAX_CONNS:20, DB_STATEMENT_TIMEOUT:5000, SUPABASE_JWT_AUDIENCE:'authenticated', SUPABASE_JWT_ALGORITHMS:['ES256'], AUTH_REQUEST_TIMEOUT:10000, JWKS_CACHE_TTL:900000, STATUS_CACHE_TTL:15000, REDIS_KEY_PREFIX:'nustverse', NATS_STREAM_NAME:'NUSTVERSE_EVENTS', NATS_SUBJECT_PREFIX:'nustverse', NATS_CONNECT_TIMEOUT:5000, NATS_PUBLISH_TIMEOUT:2000, STORAGE_PROVIDER:'minio', STORAGE_REGION:'us-east-1', STORAGE_USE_SSL:false, STORAGE_QUARANTINE_BUCKET:'quarantine', STORAGE_CLEAN_BUCKET:'resources', STORAGE_AVATAR_BUCKET:'avatars', CORS_ALLOWED_ORIGINS:['http://127.0.0.1:3001'], API_REQUEST_TIMEOUT:15000, API_JSON_MAX_BYTES:65536, API_PRIVATE_ROUTES_ENABLED:false } as Config;
}
export function result(rows: QueryResultRow[] = []): QueryResult { return { rows, rowCount:rows.length,command:'SELECT',oid:0,fields:[] }; }
export function actorRow(value: Actor = actor) { return {id:value.id,verified:value.emailVerified,has_profile:value.hasProfile,complete:value.complete,suspended:value.suspended,roles:value.roles,scopes:value.scopes,permissions:value.permissions??[]}; }
export type QueryHandler = (sql: string, values: unknown[]) => QueryResultRow[] | Promise<QueryResultRow[]>;
export function makeDeps(handler: QueryHandler = () => [], who: Actor = actor): Dependencies {
  const query = vi.fn(async (sql:string, values:unknown[] = []) => result(sql.includes('AS has_profile') ? [actorRow(who)] : await handler(sql,values)));
  const tx = {query} as unknown as PoolClient;
  return { db:{query} as unknown as Dependencies['db'], withTx:vi.fn(async fn => fn(tx)) as Dependencies['withTx'], authenticate:vi.fn(async () => who),rateLimit:vi.fn(async () => {}),invalidateActor:vi.fn(async () => {}),afterResponse:vi.fn(),auth:{...authClient,register:vi.fn(async () => ({exists:false})),login:vi.fn(async () => session),refresh:vi.fn(async () => session),logout:vi.fn(async () => {}),verifyEmail:vi.fn(async () => session),resend:vi.fn(async () => {}),requestPasswordReset:vi.fn(async () => {}),requestEmailChange:vi.fn(async () => {}),requestReauthentication:vi.fn(async () => {}),changePassword:vi.fn(async () => {})},config };
}
// Unsigned test token; only its session_id claim is read.
export const session = {access_token:'eyJhbGciOiJIUzI1NiJ9.eyJzZXNzaW9uX2lkIjoiMzMzMzMzMzMtMzMzMy00MzMzLTgzMzMtMzMzMzMzMzMzMzMzIn0.c3ludGhldGlj',refresh_token:'synthetic-refresh',expires_in:3600,token_type:'bearer' as const,user:{id,email_verified:true}};
export function context(deps = makeDeps(), who: Actor = actor): RequestContext { return {requestId:'synthetic-request',signal:new AbortController().signal,deps,actor:who}; }
export const ownProfile = {id,email:'student@example.test',email_verified:true,has_profile:true,is_profile_complete:true,display_name:'Student',show_section:false,show_residence:false,batch_self_changes:0,is_suspended:false,roles:['student'],avatar_url:null};
