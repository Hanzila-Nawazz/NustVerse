# `frontend/tests/integration.test.ts`

## Tests to implement
Opt-in local-only PostgreSQL/GoTrue/Redis/NATS/MinIO/ClamAV/Mailpit with synthetic fixtures. Replay migrations without editing them, restricted-role deny tests, concurrent submit/hash/report and role changes, full uploaded and link revision to review/search/download/notification, replacement search disappearance, broker restart and durable outbox replay, cleanup assertions. Do not run hosted, shared resets, real emails or real data.

Import describe/it/expect from vitest; use real domain code and injected boundary fakes for unit tests,
local disposable services for integration. No production network or credentials. Tests must assert behavior,
negative/security paths and transaction outcomes, not repeat the implementation. Unit suite mandatory,
integration skips clearly reported. API coverage >=60% for lines, statements, functions and branches.
SRS mapping: ENDPOINTS IDs for every covered operation, SEC1-8, REL3 and MNT1-3 cross-cutting.

## API core phase clarification
API core integration is opt-in through scripts/test-api-core.sh: fresh loopback PostgreSQL 17.12, all migrations, minimal Auth fixture, nonowner API role with disposable policies and a separate denied role, synthetic profile/catalogue tests and batch concurrency. This is not live GoTrue/Kong/Redis/NATS/MinIO integration. Those full-stack acceptance cases remain deferred.

Verify that actor loading succeeds for a confirmed ID and fails for an unknown ID with Auth schema usage revoked. Direct Auth reads and writes must fail. The denied role must also fail to execute the lookup.
