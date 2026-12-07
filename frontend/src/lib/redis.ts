import 'server-only';
import Redis from 'ioredis';
import { createHash } from 'node:crypto';
import { getConfig } from './config';
import { AppError } from './errors';
let redis: Redis | undefined;
export function getRedis(): Redis {
  if (redis?.status === 'end') redis = undefined;
  if (!redis) {
    redis = new Redis(getConfig().REDIS_URL, { lazyConnect: true, connectTimeout: 2000, commandTimeout: 2000, maxRetriesPerRequest: 1, enableOfflineQueue: false, retryStrategy: times => times > 3 ? null : Math.min(times * 200, 1000) });
    redis.on('error', () => { /* Commands propagate sanitized failures. */ });
  }
  return redis;
}
export async function redisClient(): Promise<Redis> { const r = getRedis(); if (r.status === 'wait') await r.connect(); return r; }
const counterScript = `local n = redis.call('INCR', KEYS[1]); if n == 1 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end; return {n, redis.call('TTL', KEYS[1])}`;
export async function enforceRateLimit(key: string, limit: number, windowSeconds: number): Promise<void> {
  if (!Number.isInteger(limit) || limit < 1 || !Number.isInteger(windowSeconds) || windowSeconds < 1) throw new Error('Invalid rate limit');
  try {
    const hash = createHash('sha256').update(key).digest('hex');
    const result = await (await redisClient()).eval(counterScript, 1, `${getConfig().REDIS_KEY_PREFIX}:rate:${hash}`, windowSeconds) as [number, number];
    if (result[0] > limit) throw new AppError(429, 'rate_limited', undefined, Math.max(1, result[1]));
  } catch (e) { if (e instanceof AppError) throw e; throw new AppError(503, 'dependency_unavailable'); }
}
export async function getCachedProfile(id: string): Promise<unknown> { try { const v = await (await redisClient()).get(`${getConfig().REDIS_KEY_PREFIX}:profile:${id}`); return v ? JSON.parse(v) : undefined; } catch { return undefined; } }
export async function cacheProfile(id: string, value: unknown, ttlSeconds: number): Promise<void> {
  if (!Number.isInteger(ttlSeconds) || ttlSeconds < 1) throw new Error('Invalid cache TTL');
  try { await (await redisClient()).set(`${getConfig().REDIS_KEY_PREFIX}:profile:${id}`, JSON.stringify(value), 'EX', Math.max(1, Math.floor(Math.min(ttlSeconds, getConfig().STATUS_CACHE_TTL / 1000, 15)))); } catch { /* Optional DTO cache cannot authorize requests. */ }
}
export async function invalidateActor(id: string): Promise<void> { try { await (await redisClient()).del(`${getConfig().REDIS_KEY_PREFIX}:profile:${id}`); } catch { /* Authorization always uses fresh DB reads. */ } }
export async function closeRedis(): Promise<void> { const r = redis; redis = undefined; r?.disconnect(); }
