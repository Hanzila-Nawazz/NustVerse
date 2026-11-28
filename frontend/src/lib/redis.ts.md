# `frontend/src/lib/redis.ts`

## Exports and dependencies
Import server-only and ioredis. Export getRedis():Redis, enforceRateLimit(key,limit,windowSeconds):Promise<void>,
getCachedProfile(id), cacheProfile(id,value,ttlSeconds), invalidateActor(id):Promise<void>, closeRedis().
REDIS_URL server only, TLS outside local. Namespace nustverse; shared atomic Lua INCR+EXPIRE window counters.
IP comes from trusted Kong address chain configured at infrastructure, direct Next not publicly reachable;
never trust arbitrary X-Forwarded-For. Auth10/search60/default120 per minute IP, download60 per actor.
Key hashes IP when persisted; no email/token in keys. Return 429 Retry-After. Redis rate limiter failure 503
on bounded endpoints rather than silently allowing unlimited traffic; readiness unready. Actor DTO cache <=15s;
authorization fresh DB for all sensitive operations. Invalidate on roles/scopes/suspension/profile/support change.
Tests: concurrent threshold, TTL first hit only, window reset, spoofed headers, outage, invalidation and TTL cap.
