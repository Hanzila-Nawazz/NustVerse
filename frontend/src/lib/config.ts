import 'server-only';
import { z } from 'zod';

const duration = (fallback: string, max: number) => z.string().default(fallback).transform((s, ctx) => {
  const m = /^(\d+)(ms|s|m)$/.exec(s);
  const n = m ? Number(m[1]) * ({ ms: 1, s: 1000, m: 60000 })[m[2] as 'ms'] : NaN;
  if (!Number.isFinite(n) || n < 1 || n > max) { ctx.addIssue({ code: 'custom', message: 'Invalid duration' }); return z.NEVER; }
  return n;
});
const bool = z.enum(['true', 'false']).default('false').transform(v => v === 'true');
const jwtAlgorithms = z.string().default('ES256')
  .transform(value => value.split(',').map(algorithm => algorithm.trim()))
  .pipe(z.array(z.enum(['ES256', 'RS256'])).nonempty().refine(values => new Set(values).size === values.length));
const envSchema = z.object({
  APP_ENV: z.enum(['local', 'staging', 'production']).default('local'),
  DATABASE_URL: z.url(), DB_REQUIRE_TLS: bool, DB_CA_CERT: z.string().optional(), DB_MAX_CONNS: z.coerce.number().int().min(1).max(20).default(20), DB_STATEMENT_TIMEOUT: duration('5s', 30000),
  SUPABASE_URL: z.url(), SUPABASE_ANON_KEY: z.string().min(1), SUPABASE_JWT_ISSUER: z.url(), SUPABASE_JWT_AUDIENCE: z.string().default('authenticated'),
  SUPABASE_JWKS_URL: z.url({ protocol: /^https?$/ }).optional(), SUPABASE_JWT_ALGORITHMS: jwtAlgorithms, SUPABASE_JWT_SECRET: z.string().min(32).optional(), SUPABASE_AUTH_HOOK_SECRET: z.string().min(1),
  AUTH_CONFIRM_REDIRECT_URL: z.url(), AUTH_REQUEST_TIMEOUT: duration('10s', 15000), JWKS_CACHE_TTL: duration('15m', 3600000), STATUS_CACHE_TTL: duration('15s', 15000),
  REDIS_URL: z.url(), REDIS_KEY_PREFIX: z.string().regex(/^[a-zA-Z0-9_-]+$/).default('nustverse'),
  NATS_URL: z.url(), NATS_STREAM_NAME: z.literal('NUSTVERSE_EVENTS').default('NUSTVERSE_EVENTS'), NATS_SUBJECT_PREFIX: z.string().regex(/^[a-zA-Z0-9_-]+(?:\.[a-zA-Z0-9_-]+)*$/).default('nustverse'), NATS_CONNECT_TIMEOUT: duration('5s', 10000), NATS_PUBLISH_TIMEOUT: duration('2s', 2000),
  STORAGE_PROVIDER: z.literal('minio').default('minio'), STORAGE_ENDPOINT: z.string().min(1), STORAGE_PUBLIC_ENDPOINT: z.url(), STORAGE_REGION: z.string().default('us-east-1'), STORAGE_USE_SSL: bool, STORAGE_ACCESS_KEY: z.string().min(1), STORAGE_SECRET_KEY: z.string().min(1), STORAGE_QUARANTINE_BUCKET: z.string().default('quarantine'), STORAGE_CLEAN_BUCKET: z.string().default('resources'), STORAGE_AVATAR_BUCKET: z.string().default('avatars'),
  CORS_ALLOWED_ORIGINS: z.string().default('').transform(v => v.split(',').map(x => x.trim()).filter(Boolean)), API_REQUEST_TIMEOUT: duration('15s', 60000), API_JSON_MAX_BYTES: z.coerce.number().int().min(1).max(65536).default(65536),
  // Enable only on a listener isolated from public ingress. Headers cannot grant private reachability.
  API_PRIVATE_ROUTES_ENABLED: bool, TRUSTED_PROXY_SECRET: z.string().min(32).optional(),
}).superRefine((v, ctx) => {
  const bad = (key: keyof typeof v) => ctx.addIssue({ code: 'custom', path: [key], message: 'Invalid secure configuration' });
  if (!v.SUPABASE_JWKS_URL && !v.SUPABASE_JWT_SECRET) bad('SUPABASE_JWKS_URL');
  if (v.SUPABASE_JWT_SECRET && (v.APP_ENV !== 'local' || v.SUPABASE_JWKS_URL)) bad('SUPABASE_JWT_SECRET');
  if (v.SUPABASE_JWKS_URL) {
    const url = new URL(v.SUPABASE_JWKS_URL);
    if (url.username || url.password || url.search || url.hash) bad('SUPABASE_JWKS_URL');
  }
  if (v.APP_ENV !== 'local') {
    if (!v.DB_REQUIRE_TLS) bad('DB_REQUIRE_TLS');
    if (!v.STORAGE_USE_SSL) bad('STORAGE_USE_SSL');
    for (const k of ['SUPABASE_URL', 'SUPABASE_JWT_ISSUER', 'SUPABASE_JWKS_URL', 'AUTH_CONFIRM_REDIRECT_URL', 'STORAGE_PUBLIC_ENDPOINT'] as const) if (v[k] && new URL(v[k]).protocol !== 'https:') bad(k);
    if (new URL(v.REDIS_URL).protocol !== 'rediss:') bad('REDIS_URL');
    if (new URL(v.NATS_URL).protocol !== 'tls:') bad('NATS_URL');
    if (v.CORS_ALLOWED_ORIGINS.some(x => !x.startsWith('https://'))) bad('CORS_ALLOWED_ORIGINS');
  }
  if (!['postgres:', 'postgresql:'].includes(new URL(v.DATABASE_URL).protocol)) bad('DATABASE_URL');
  if (['postgres', 'supabase_admin'].includes(decodeURIComponent(new URL(v.DATABASE_URL).username))) bad('DATABASE_URL');
  if (v.STORAGE_CLEAN_BUCKET === v.STORAGE_QUARANTINE_BUCKET) bad('STORAGE_CLEAN_BUCKET');
  if ([v.STORAGE_QUARANTINE_BUCKET, v.STORAGE_CLEAN_BUCKET].includes(v.STORAGE_AVATAR_BUCKET)) bad('STORAGE_AVATAR_BUCKET');
  if (v.CORS_ALLOWED_ORIGINS.some(x => { try { return new URL(x).origin !== x; } catch { return true; } })) bad('CORS_ALLOWED_ORIGINS');
});
export type Config = z.infer<typeof envSchema>;
let config: Config | undefined;
export function getConfig(): Config {
  if (!config) {
    const result = envSchema.safeParse(process.env);
    if (!result.success) throw new Error(`Invalid environment keys: ${[...new Set(result.error.issues.map(i => i.path[0]))].join(', ')}`);
    config = result.data;
  }
  return config;
}
export function resetConfigForTest(): void { config = undefined; }
