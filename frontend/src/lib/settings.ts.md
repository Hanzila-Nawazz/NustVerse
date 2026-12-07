# frontend/src/lib/settings.ts

`getSettings()` loads typed Next policy values from PostgreSQL and caches their snapshot in Redis for 10 seconds. The SQL transaction and durable outbox commit before the API invalidates Redis. Each process listens for `settings.changed` on the configured NATS subject prefix. Redis generation checks prevent a concurrent read from filling a snapshot after invalidation. PostgreSQL serves cache misses and Redis outages. Settings carry no credentials.

`invalidateSettings()` evicts the shared snapshot and advances its generation. A missed signal is repaired by expiry. Test the route policy, Redis cache fill and invalidation, broker delivery, and PostgreSQL fallback.
