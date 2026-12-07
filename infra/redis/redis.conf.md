# `infra/redis/redis.conf`

## Local Redis configuration
Bind private container network only, protected-mode yes, auth from REDIS_PASSWORD runtime secret,
appendonly yes, appendfsync everysec, maxmemory128mb, maxmemory-policy noeviction. Never embed password.
API and Kong use Redis for atomic rate limits and bounded profile DTO cache, never authorization source.
Separate prefixes prevent counter collisions. No host port, TLS required for deployment; local private Docker
plaintext allowed. No volatile/allkeys eviction of security counters. Healthcheck uses secret env without
printing it. Tests local PING/auth, atomic TTL/limit, persistence and bounded memory/outage behavior.
