# frontend/tests/settings-integration.test.ts

Run against the disposable PostgreSQL, Redis and NATS services from `scripts/test-api-core.sh`. Test authorization, bounds by type, audit/outbox atomicity, retry idempotency, Redis invalidation on NATS, token lifetime, and audited catalogue corrections.
